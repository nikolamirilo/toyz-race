// Frame-rate limit. A phone with a 120 Hz screen that can only draw ~90 frames a second mixes 8 ms and 16 ms frames,
// and that uneven rhythm looks jerkier than a steady 60. With a limit set, the game draws on every n-th screen refresh
// (n a whole number), so every frame is on screen for the same time. It also saves battery and heat.
//
// The screen's refresh interval is measured from requestAnimationFrame itself (callbacks, skipped ones included):
// every half second, the average of the gaps close to the shortest one. The shortest alone reads too short (timestamp
// jitter), a plain average too long (hitches). 60 / 90 / 120 / 144 Hz screens all work without being told.

/** Settings values: 0 = no limit (the screen's own rate). */
export const FRAME_RATES = [0, 120, 60, 30];

export function createFrameCap() {
  let cap = 0;           // frames per second, 0 = off
  let vsync = 1000 / 60; // ms, estimated screen refresh interval
  let lastRaf = 0;
  const gaps = new Float32Array(256);
  let n = 0, windowMs = 0;
  let lastDrawn = -Infinity;

  /** n: draw on every n-th refresh. A rate that does not divide the screen's evenly rounds to the nearest rate that does. */
  const every = () => {
    if (!cap) return 1;
    const hz = 1000 / vsync;
    return Math.max(1, Math.floor(hz / cap + 0.15));
  };

  return {
    /** frames per second, 0 = no limit */
    set(fps) { cap = FRAME_RATES.includes(fps) ? fps : 0; },
    get cap() { return cap; },
    get refreshHz() { return 1000 / vsync; },
    /** the frame rate the game actually aims for with this screen and limit */
    get targetHz() { return 1000 / vsync / every(); },
    /** Call at the top of every animation frame; false = skip this one (do not simulate, do not draw). */
    shouldDraw(now) {
      const gap = now - lastRaf;
      lastRaf = now;
      if (gap > 2 && gap < 100) {
        if (n < gaps.length) gaps[n++] = gap;
        windowMs += gap;
        if (windowMs > 500) {
          let min = Infinity;
          for (let i = 0; i < n; i++) if (gaps[i] < min) min = gaps[i];
          let sum = 0, cnt = 0;
          for (let i = 0; i < n; i++) if (gaps[i] < min * 1.35) { sum += gaps[i]; cnt++; }
          const est = sum / cnt;
          // a new screen rate (window moved, battery saver) is taken at once, small drift is smoothed
          vsync += (est - vsync) * (Math.abs(est - vsync) > vsync * 0.2 ? 1 : 0.3);
          n = 0; windowMs = 0;
        }
      }
      const k = every();
      if (k === 1) { lastDrawn = now; return true; }
      // half a refresh of slack absorbs timestamp jitter without ever drawing two refreshes in a row
      if (now - lastDrawn >= k * vsync - vsync * 0.5) { lastDrawn = now; return true; }
      return false;
    },
  };
}
