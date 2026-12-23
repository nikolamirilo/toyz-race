// Split screen: how the screen is cut up for N players (docs/SPLIT-SCREEN.md, "Screen layouts").
// Every player gets a view of the same size, as close to 16:9 as possible; 2 players always sit side by side.
// When the grid has one cell more than there are players, that cell is the map + standings.

export const MAX_SEATS = 6;
const TARGET = 16 / 9;
/** candidate grids per player count, [columns, rows]; the first wins a tie */
const GRIDS = {
  1: [[1, 1]],
  2: [[2, 1]], // decided: side by side
  3: [[2, 2]],
  4: [[2, 2]],
  5: [[3, 2], [2, 3]],
  6: [[3, 2], [2, 3]],
};

/**
 * @param {number} n players (1…6)
 * @param {number} w screen width in px
 * @param {number} h screen height in px
 * @returns {{ cols: number, rows: number, cells: { x: number, y: number, w: number, h: number }[],
 *   spare: { x: number, y: number, w: number, h: number } | null }}  cells: one per player, in seat order, from the
 *   top left; x / y from the top left of the screen, whole pixels
 */
export function couchLayout(n, w, h) {
  n = Math.max(1, Math.min(MAX_SEATS, n | 0));
  w = Math.max(1, w);
  h = Math.max(1, h);
  let best = GRIDS[n][0], bestErr = Infinity;
  for (const g of GRIDS[n]) {
    const err = Math.abs(Math.log((w / g[0]) / (h / g[1]) / TARGET));
    if (err < bestErr - 1e-9) { best = g; bestErr = err; }
  }
  const [cols, rows] = best;
  const rects = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = Math.round((c * w) / cols), x1 = Math.round(((c + 1) * w) / cols);
      const y0 = Math.round((r * h) / rows), y1 = Math.round(((r + 1) * h) / rows);
      rects.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
  }
  return { cols, rows, cells: rects.slice(0, n), spare: rects.length > n ? rects[n] : null };
}

/**
 * The vertical field of view for a view of this shape, so that its horizontal field of view stays what the game
 * uses on a 16:9 screen (`baseFov` vertical there). Clamped so a very narrow view does not turn into a fish-eye.
 * @param {number} aspect width / height of the view
 * @param {number} [baseFov] the game's vertical field of view on 16:9, degrees
 */
export function fovFor(aspect, baseFov = 62) {
  const half = Math.tan((baseFov * Math.PI) / 360) * TARGET; // tan(horizontal / 2) on 16:9
  const v = (2 * Math.atan(half / Math.max(0.2, aspect)) * 180) / Math.PI;
  return Math.max(50, Math.min(78, v));
}
