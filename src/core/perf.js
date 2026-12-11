// Adaptive resolution: keeps the frame rate up by trading pixels, the cheapest thing a fill-rate bound phone can give.
//
// The render scale is a multiplier on the pixel ratio the quality setting allows. It steps down quickly when frames
// run long and probes back up slowly; a probe that makes frames long again is undone and the next one waits longer.
// vsync hides headroom (a frame never comes in under the display interval), so going up is always an experiment.

const STEPS = [1, 0.88, 0.77, 0.68, 0.6, 0.52];

export function createPerf({ apply, minScale = 0.6 }) {
  let level = 0;
  let enabled = true;
  let budget = 1 / 60;        // seconds per frame we want to hold
  let refresh = 1 / 60;       // estimated display interval
  let window = 0, frames = 0, slow = 0, sum = 0;
  let settle = 1.2;           // seconds ignored after a change (load hitches, buffer reallocation)
  let calm = 0;               // seconds of good frames at this level
  let probeWait = 8;          // seconds of calm before trying a higher level
  let probing = false;        // the current level is an experiment
  let fps = 60;
  let shortest = 1, shortestAge = 0;

  const maxLevel = () => {
    let m = 0;
    for (let i = 0; i < STEPS.length; i++) if (STEPS[i] >= minScale - 1e-6) m = i;
    return m;
  };

  function set(next) {
    next = Math.max(0, Math.min(maxLevel(), next));
    if (next === level) return false;
    level = next;
    settle = 0.9; window = 0; frames = 0; slow = 0; sum = 0; calm = 0;
    apply(STEPS[level]);
    return true;
  }

  return {
    get scale() { return STEPS[level]; },
    get level() { return level; },
    get fps() { return fps; },
    get refresh() { return 1 / refresh; },
    get enabled() { return enabled; },
    set enabled(v) { enabled = !!v; if (!enabled) set(0); },
    setMinScale(v) { minScale = v; if (level > maxLevel()) set(maxLevel()); },
    /** Forget what was measured (new track, quality change): a load hitch must not count as a slow frame. */
    reset(keepLevel = true) {
      settle = 1.5; window = 0; frames = 0; slow = 0; sum = 0; calm = 0; probing = false;
      if (!keepLevel) { probeWait = 8; set(0); }
    },
    /**
     * Call once per rendered frame with the RAW frame time (seconds). `active` is false while the game is not being
     * simulated (menus keep their resolution, a paused tab says nothing about speed).
     */
    frame(dt, active = true) {
      if (!(dt > 0) || dt > 0.25) return;
      fps += (1 / dt - fps) * 0.05;
      // display interval = the shortest frame seen lately (frames cannot beat vsync)
      shortestAge += dt;
      if (dt < shortest || shortestAge > 4) { shortest = Math.max(1 / 240, dt); shortestAge = 0; }
      refresh += (Math.max(shortest, 1 / 240) - refresh) * 0.1;
      // hold 60: on faster displays extra frames are welcome but never worth dropping resolution for
      budget = Math.max(1 / 60, refresh);
      if (!enabled || !active) return;
      if (settle > 0) { settle -= dt; return; }

      window += dt; frames++; sum += dt;
      if (dt > budget * 1.22) slow++;
      if (window < 1) return;

      const avg = sum / frames;
      const slowFrac = slow / frames;
      const bad = avg > budget * 1.12 || slowFrac > 0.3;
      const good = avg < budget * 1.05 && slowFrac < 0.08;
      window = 0; frames = 0; slow = 0; sum = 0;

      if (bad) {
        if (probing) probeWait = Math.min(90, probeWait * 2); // the step up did not hold: try again much later
        probing = false;
        // far over budget: drop two levels at once
        set(level + (avg > budget * 1.45 ? 2 : 1));
        return;
      }
      if (good) {
        calm += 1;
        if (probing && calm >= 3) { probing = false; probeWait = Math.max(8, probeWait * 0.75); }
        if (level > 0 && calm >= probeWait) { if (set(level - 1)) probing = true; }
      } else {
        calm = Math.max(0, calm - 1);
      }
    },
  };
}
