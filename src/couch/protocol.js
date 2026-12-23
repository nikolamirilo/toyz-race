// Split screen: what the screen (TV) and the phones say to each other, inside the relay's `msg` frames
// (docs/SPLIT-SCREEN.md, "Messages"). Shared by the game (src/couch/) and the phone page (src/pad/): no DOM here.

export { MAX_SEATS } from './layout.js';

/** one fixed colour per seat: the frame and name tag of that player's view on the TV */
export const SEAT_COLORS = ['#ff4d6d', '#3c8dff', '#ffd23f', '#41d67a', '#c05cff', '#ff8a3c'];

/** a phone sends its controls this often while racing (and on every change) */
export const INPUT_HZ = 30;
/** racing: a phone quiet for this long has lost its connection (its car lets go of the gas, the race pauses) */
export const LOST_MS = 500;
/** a seat whose phone has been quiet this long may be taken by another phone with the same link */
export const STALE_MS = 4000;
/** the longest name a player can type */
export const NAME_MAX = 16;

/** a new seat secret: 10 random letters and digits */
export function newKey() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(10);
  (globalThis.crypto || /** @type {any} */ ({ getRandomValues: (/** @type {Uint8Array} */ b) => { for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256); return b; } })).getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += abc[b % abc.length];
  return s;
}

/**
 * The link in a seat's QR code. The room, seat and secret ride in the #fragment: it is never sent to a server, and
 * an installed game's service worker serves pad.html for it like any other visit.
 * @param {string} origin  e.g. https://toyzrace.example.com
 * @param {string} code  @param {number} seat 0…5  @param {string} key
 */
export function padUrl(origin, code, seat, key) {
  return `${String(origin).replace(/\/+$/, '')}/pad.html#r=${encodeURIComponent(code)}&s=${seat + 1}&k=${encodeURIComponent(key)}`;
}

/** @param {string} hash location.hash of pad.html @returns {{ code: string, seat: number, key: string } | null} */
export function parsePadHash(hash) {
  const q = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const code = String(q.get('r') || '').toUpperCase(), seat = (parseInt(q.get('s') || '', 10) || 0) - 1, key = String(q.get('k') || '');
  if (!/^[A-Z]{4}$/.test(code) || !(seat >= 0 && seat < 6) || !/^[A-Za-z0-9]{6,32}$/.test(key)) return null;
  return { code, seat, key };
}

/** a name as typed: trimmed, single spaces, at most NAME_MAX characters */
export function cleanName(name) {
  return String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
}

const clamp1 = (v) => (v > 1 ? 1 : v < -1 ? -1 : v || 0);
/**
 * A phone's controls as the TV reads them from a `pad-in` message.
 * @param {any} d { s, th, st, hb, f, sp }: sequence, throttle −1…1, steer −1…1 (+1 = left), handbrake 0/1, and two
 *   counters that go up by one on every tap of Item / Ultimate
 */
export function readInput(d) {
  const o = d && typeof d === 'object' ? d : {};
  return {
    seq: Number.isFinite(o.s) ? o.s | 0 : 0,
    throttle: clamp1(+o.th),
    steer: clamp1(+o.st),
    handbrake: !!o.hb,
    fireN: Number.isFinite(o.f) ? o.f | 0 : 0,
    specialN: Number.isFinite(o.sp) ? o.sp | 0 : 0,
  };
}

/** #rrggbb -> [r, g, b] 0…1 */
function rgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  const n = m ? parseInt(m[1], 16) : 0x3c8dff;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** relative luminance 0…1 */
export function luminance(hex) {
  const [r, g, b] = rgb(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function shade(hex, k) {
  const [r, g, b] = rgb(hex);
  const f = (c) => Math.round(Math.max(0, Math.min(1, k < 0 ? c * (1 + k) : c + (1 - c) * k)) * 255).toString(16).padStart(2, '0');
  return '#' + f(r) + f(g) + f(b);
}

/**
 * The phone controller's look for a car: a gradient of its main colour, panels and text that read on it, and the
 * accent colour for outlines. Black or white text by how light the colour is.
 * @param {string} color  @param {string} [accent]
 */
export function carTheme(color, accent) {
  const light = luminance(color) > 0.42;
  return {
    top: shade(color, 0.18),
    bottom: shade(color, -0.55),
    ink: light ? '#14182c' : '#ffffff',
    panel: light ? 'rgba(20,24,44,.16)' : 'rgba(255,255,255,.14)',
    panelOn: light ? 'rgba(20,24,44,.34)' : 'rgba(255,255,255,.32)',
    line: accent || (light ? '#14182c' : '#ffffff'),
    accent: accent || '#ffffff',
    accentInk: luminance(accent || '#ffffff') > 0.42 ? '#14182c' : '#ffffff',
  };
}
