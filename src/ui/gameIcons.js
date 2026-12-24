// Drawn icons for the items and the signature powers (ultimates): thin line drawings on a 24x24 grid in the current
// text colour, like the menu icons. Plain SVG markup, so the per-frame HUD (hud.js, no React) and the React screens
// share one set. Keyed by item id and by power id.

const ITEM = {
  rocket: '<path d="M12 2.5c3 2.2 4 6 3.2 10L12 15.7 8.8 12.5C8 8.5 9 4.7 12 2.5z"/><circle cx="12" cy="8.5" r="1.6"/><path d="M9 12.5l-3 2.2 1 3.3 2.4-2.4M15 12.5l3 2.2-1 3.3-2.4-2.4M11 18.5l1 3 1-3"/>',
  turbo: '<rect x="3.5" y="7" width="15" height="10" rx="2"/><path d="M18.5 10.5h2v3h-2"/><path d="M12 8.8l-2.6 3.6h3.2l-1.6 3"/>',
  glue: '<path d="M4.5 15c0-4 3.3-6.5 7.5-6.5s7.5 2.5 7.5 6.5c0 2.8-3.4 4-7.5 4s-7.5-1.2-7.5-4z"/><path d="M8 19v2.2M15.5 19v1.6"/><circle cx="9.5" cy="13" r="1"/><circle cx="14.5" cy="12" r=".7"/>',
  pulse: '<circle cx="12" cy="12" r="8.5"/><path d="M13.2 5.5L9.8 12h4.4L10.8 18.5"/>',
  marble: '<circle cx="12" cy="12" r="8.5"/><path d="M5.2 10c3.2 2.3 6.6-2.2 13.4 1M5.8 15.5c4.2 1.2 7.4-3.2 12-1.2"/>',
  shield: '<path d="M12 2.8l7.5 3.2v5.3c0 5.1-3.2 8.3-7.5 10-4.3-1.7-7.5-4.9-7.5-10V6z"/><path d="M12 8l3 1.7v3.6L12 15l-3-1.7V9.7z"/>',
  zaptow: '<path d="M6 3.5v8.5a6 6 0 0 0 12 0V3.5h-4V12a2 2 0 0 1-4 0V3.5z"/><path d="M6 7.5h4M14 7.5h4"/>',
  shockcloud: '<path d="M7 15.5a4 4 0 0 1-.3-8 5.2 5.2 0 0 1 9.9 1.3 3.4 3.4 0 0 1 .4 6.7z"/><path d="M12.2 15.5l-2.2 3h3.2l-2 3"/>',
  pogo: '<path d="M7 4.5h10M7 20.5h10M8 7.5l8 1.8-8 1.8 8 1.8-8 1.8 8 1.8"/>',
  bigpaw: '<path d="M12 12.5c2.6 0 4.6 2.2 4.6 4.3 0 1.7-1.6 2.7-4.6 2.7s-4.6-1-4.6-2.7c0-2.1 2-4.3 4.6-4.3z"/><circle cx="6" cy="10.5" r="1.9"/><circle cx="9.6" cy="6.6" r="1.9"/><circle cx="14.4" cy="6.6" r="1.9"/><circle cx="18" cy="10.5" r="1.9"/>',
  blocks: '<rect x="3.5" y="12.5" width="7.5" height="7.5" rx="1"/><rect x="13" y="12.5" width="7.5" height="7.5" rx="1"/><rect x="8.2" y="3.8" width="7.5" height="7.5" rx="1"/>',
  jumbo: '<path d="M7 8h10v12.5H7z"/><path d="M7 8l2-3.5h6L17 8M14 4.5l2.5-2.5"/><path d="M9.5 13.5h5M12 11v5"/>',
  glider: '<path d="M2.8 11.2L21 4l-6 16.5-3.2-6.3z"/><path d="M11.8 14.2L21 4"/>',
  jammer: '<path d="M12 21.5V11"/><circle cx="12" cy="9" r="2"/><path d="M8 5.2a5.6 5.6 0 0 0 0 7.6M16 5.2a5.6 5.6 0 0 1 0 7.6M5 2.6a9.6 9.6 0 0 0 0 12.8M19 2.6a9.6 9.6 0 0 1 0 12.8"/>',
  spintwins: '<circle cx="7" cy="14.5" r="3.2"/><circle cx="17" cy="9.5" r="3.2"/><path d="M3 9.5c3-4 11-6 16-3M21 14.5c-3 4-11 6-16 3"/>',
  firecracker: '<path d="M5.5 21l3-10.5 3 .9-3 10.5zM12 21l2-10.5 3 .6-2 10.5z"/><path d="M10.2 10.5c0-2.2 1.3-3.8 3.2-4.4M18 5.8l1.6-1.6M19.8 9h2.2M15.6 3.4l.5-2"/>',
  boomerang: '<path d="M3 18C5.6 11 9.4 7.5 12 7.5s6.4 3.5 9 10.5c-1 .9-2 .9-2.8.2C16.4 13.6 14.2 11 12 11s-4.4 2.6-6.2 7.2c-.8.7-1.8.7-2.8-.2z"/>',
  tickbomb: '<circle cx="11" cy="14" r="7"/><path d="M15.6 8.6l2-2M17.6 6.6l1 1M19.6 3.6l1.6-1M11 10.5V14l2.2 1.6"/>',
  volley: '<path d="M12 21v-9M12 12l-1.6-2.2L12 4l1.6 5.8zM7 21l-2-7.5M5 13.5l-1-2.5 2.5-3.5.5 4zM17 21l2-7.5M19 13.5l1-2.5-2.5-3.5-.5 4z"/>',
  hunter: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.2"/><path d="M12 1.8v4M12 18.2v4M1.8 12h4M18.2 12h4"/>',
  balloon: '<path d="M12 2.8c3.9 0 6.6 3 6.6 6.8 0 4.5-3.4 7.7-6.6 7.7s-6.6-3.2-6.6-7.7c0-3.8 2.7-6.8 6.6-6.8z"/><path d="M12 17.3l-1.2 1.8h2.4zM12 19.1c-.6 1.2.2 2.1 1 2.6"/><path d="M9 7.5c.5-1 1.3-1.6 2.2-1.9"/>',
  snowglobe: '<circle cx="12" cy="10.5" r="7.5"/><path d="M5.5 18h13l1.2 3.5H4.3z"/><path d="M12 6.5v8M8.5 8.5l7 4M8.5 12.5l7-4"/>',
  warp: '<circle cx="12" cy="12" r="9"/><path d="M12 12a1.5 1.5 0 0 1 1.5 1.5A3 3 0 0 1 10.5 16.5 4.5 4.5 0 0 1 6 12a6 6 0 0 1 6-6 7 7 0 0 1 7 6"/>',
};

export const POWER = {
  sugarrush: '<circle cx="12" cy="12" r="4"/><path d="M8.2 10.5L3.5 8v8l4.7-2.5M15.8 10.5L20.5 8v8l-4.7-2.5M10 10l4 4"/>',
  tripleskip: '<path d="M2.5 18.5c1.3-4.5 3.2-4.5 4.5 0M8.5 18.5c1.6-6 4.4-6 6 0M15 18.5c1.8-7.5 4.7-7.5 6.5 0"/>',
  crumbplough: '<circle cx="12" cy="12" r="8"/><circle cx="9" cy="9.5" r="1"/><circle cx="14.5" cy="9" r="1"/><circle cx="12.5" cy="14.5" r="1"/><circle cx="8.5" cy="14" r=".6"/>',
  mudfling: '<path d="M12 5c2.2 4 6 6.2 6 10a6 6 0 0 1-12 0c0-3.8 3.8-6 6-10z"/><path d="M3.5 8.5l2 1M20.5 8.5l-2 1M6 3.2l1 2M18 3.2l-1 2"/>',
  earthquake: '<path d="M2.5 14.5h19M12 14.5l-2 3 3 1.3-1.2 3M7 14.5l-1.3 4.5M17 14.5l2 4.5"/><path d="M7.5 10.5L12 5l4.5 5.5"/>',
  scorchmarks: '<path d="M12 2.8c1 4.2 5.5 5.4 5.5 10.4a5.5 5.5 0 0 1-11 0c0-3 2-4.3 2-6.3 1.2 1 2 2.2 2.1 3.4 1.2-2 1.4-4.2 1.4-7.5z"/>',
  slipstreamlance: '<path d="M2.5 12H19M14.5 7l5 5-5 5M2.5 7.5h7M2.5 16.5h7"/>',
  sparkblink: '<path d="M12 2.5V7M12 17v4.5M2.5 12H7M17 12h4.5M5.5 5.5l3 3M15.5 15.5l3 3M5.5 18.5l3-3M15.5 8.5l3-3"/><circle cx="12" cy="12" r="2"/>',
  blackhole: '<path d="M12 12a1 1 0 0 1 1 1 2 2 0 0 1-2 2 3 3 0 0 1-3-3 4 4 0 0 1 4-4 5 5 0 0 1 5 5 6 6 0 0 1-6 6 7 7 0 0 1-7-7 8 8 0 0 1 8-8"/>',
  predator: '<path d="M6 3.5l4 17M11.2 3.5l3 17M16.5 3.5l2 17"/>',
  swarm: '<circle cx="6.5" cy="7.5" r="2.2"/><circle cx="17.5" cy="8.5" r="2.2"/><circle cx="12" cy="16.5" r="2.2"/><path d="M4.5 5L3.5 4M8.5 5l1-1M15.5 6l-1-1M19.5 6l1-1M10 14l-1-1M14 14l1-1"/>',
  mirage: '<path d="M3.5 17h11.5l-2-4.5H6z"/><path d="M8.5 11.5H20l-2-4.5h-7.5z" stroke-dasharray="2 2"/>',
  neondrift: '<path d="M3.5 20.5c0-8.5 6-14.5 17-14.5"/><path d="M8 20.5c0-6 4-10 12.5-10" stroke-dasharray="2 2.2"/>',
  blackout: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.8 6.8 0 0 0 10.5 10.5z"/><path d="M16 3.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/>',
  balloonhop: '<path d="M12 2.8a5.4 5.4 0 0 1 5.4 5.4c0 4.2-3.2 7.3-5.4 7.3S6.6 12.4 6.6 8.2A5.4 5.4 0 0 1 12 2.8z"/><path d="M12 15.5l-1 1.6h2L12 15.5v6"/>',
  lidslam: '<path d="M4 11.5h16v8.5H4z"/><path d="M4 11.5L6.2 5h11.6l2.2 6.5"/><path d="M10 8.2h4M8 15.5l2 1.5 2-1.5 2 1.5 2-1.5"/>',
  surge: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
};

const wrap = (inner) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

/** SVG markup for an item id, or '' when there is no drawing for it */
export function itemIconSvg(id) {
  return ITEM[id] ? wrap(ITEM[id]) : '';
}

/** SVG markup for a power id (POWERS[car].id), or the star */
export function powerIconSvg(id) {
  return wrap(POWER[id] || POWER.surge);
}

/** the accent colour of an item, for its HUD slot */
export const ITEM_COLOR = {
  rocket: '#ff4d5e', turbo: '#5ec8ff', glue: '#9b7bff', pulse: '#b79bff', marble: '#62b6ff', shield: '#19e68c',
  zaptow: '#ff6ad5', shockcloud: '#ffd84a', pogo: '#ffa23a', bigpaw: '#ff8f6b', blocks: '#ffc23a', jumbo: '#ff7ac8',
  glider: '#e8f0ff', jammer: '#ff4dff', spintwins: '#48c8ff', firecracker: '#ff5a3a', boomerang: '#18d6c0', tickbomb: '#ff8a2a',
  volley: '#ffb02e', hunter: '#ff2a3a', balloon: '#3aa8ff', snowglobe: '#9be4ff', warp: '#b46bff',
};
