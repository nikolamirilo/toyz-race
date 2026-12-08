// Automatic render resolution.
//
// A GPU that cannot keep up with the chosen quality gets fewer pixels to draw instead of a choppy frame
// rate. The controller watches frame times during races: when frames arrive slower than about 52 fps for a
// couple of seconds it steps the render scale down; after a long smooth stretch it tries one step back up
// and keeps it only if the frame rate holds (waiting longer before the next try each time it fails).
// Two steps down that do not make frames faster mean resolution is not what limits the frame rate (the
// browser caps it, e.g. battery saver, or the CPU is the bottleneck): they are undone and the controller
// stops lowering the resolution until the next race.
//
// Pure logic (no DOM, no three.js): the integrator feeds it frame intervals and applies `scale`.

/** render scale per level, as a share of the quality setting's pixel ratio (each step ~30% fewer pixels; below half it gets too blurry) */
export const SCALE_STEPS = [1, 0.85, 0.72, 0.6, 0.5];

const WINDOW_MS = 1200;      // frame times are judged per window, by the median (ignores single hitches)
const MIN_FRAMES = 20;
const SLOW_MS = 1000 / 52;   // median frame interval above this is too slow
const SMOOTH_MS = 1000 / 57; // ...and at or below this is smooth
const SLOW_WINDOWS = 2;      // consecutive slow windows before stepping down
const HELPED = 0.93;         // a step down must cut the median frame time by at least 7%
const UP_WAIT_MS = 20000;    // smooth time before the first try one step up
const UP_WAIT_MAX_MS = 160000;

export class AutoScale {
  /**
   * @param {object} [o]
   * @param {number} [o.level] starting level (e.g. remembered from the last session)
   * @param {(level: number, scale: number) => void} [o.onChange] called whenever the level changes
   */
  constructor({ level = 0, onChange = null } = {}) {
    this.enabled = true;
    this.level = clampLevel(level);
    this.onChange = onChange;
    this._reset();
    this.upWait = UP_WAIT_MS;
  }

  get scale() { return this.enabled ? SCALE_STEPS[this.level] : 1; }
  get maxLevel() { return SCALE_STEPS.length - 1; }

  setEnabled(on) {
    on = !!on;
    if (on === this.enabled) return;
    this.enabled = on;
    this._reset();
    if (this.onChange) this.onChange(this.level, this.scale);
  }

  /** forget the current judgement (new race, quality changed, resumed from pause): measure afresh */
  restart({ level } = {}) {
    if (level !== undefined && clampLevel(level) !== this.level) {
      this.level = clampLevel(level);
      if (this.onChange) this.onChange(this.level, this.scale);
    }
    this._reset();
    this.locked = false;
    this.upWait = UP_WAIT_MS;
  }

  _reset() {
    this.win = [];
    this.winMs = 0;
    this.slow = 0;
    this.smoothMs = 0;
    this.pending = null;
    this.settle = 1;     // windows to skip (right after a change the frame times are not representative)
    if (this.locked === undefined) this.locked = false;
  }

  /**
   * Feed one frame. `ms` is the time since the previous frame; `measuring` false (menus, pause, loading)
   * drops the frame and starts a fresh window. Returns true when the level changed.
   */
  frame(ms, measuring = true) {
    if (!this.enabled || !measuring || !(ms > 0) || ms > 250) {
      // a stall this long is a hitch or the tab coming back, not the steady frame rate
      if (this.win.length) { this.win.length = 0; this.winMs = 0; }
      return false;
    }
    this.win.push(ms);
    this.winMs += ms;
    if (this.winMs < WINDOW_MS || this.win.length < MIN_FRAMES) return false;
    const median = medianOf(this.win);
    const dur = this.winMs;
    this.win.length = 0;
    this.winMs = 0;
    return this._judge(median, dur);
  }

  _judge(median, dur) {
    if (this.settle > 0) { this.settle--; return false; }
    const p = this.pending;
    if (p) {
      this.pending = null;
      if (p.dir < 0) {
        // stepped down: keep it if frames got faster
        if (median > SLOW_MS && median > p.before * HELPED) {
          // With vsync, frame times come in whole refreshes (50 -> 33 -> 17 ms), so one step can help
          // without showing it yet: try one more. If two steps together did nothing, resolution is not
          // what limits the frame rate: go back to where we started and stop lowering it.
          if (!p.strike && this.level < this.maxLevel) {
            this.pending = { dir: -1, from: p.from, before: p.before, strike: true };
            return this._set(this.level + 1);
          }
          this.locked = true;
          return this._set(p.from);
        }
        this.slow = median > SLOW_MS ? 1 : 0; // better but still slow: counts towards the next step
      } else if (median > SLOW_MS) {
        // tried a step up and it was too much: go back and wait longer before the next try
        this.upWait = Math.min(UP_WAIT_MAX_MS, this.upWait * 2);
        return this._set(p.from);
      }
      return false;
    }
    if (median > SLOW_MS) {
      this.smoothMs = 0;
      if (++this.slow >= SLOW_WINDOWS && !this.locked && this.level < this.maxLevel) {
        this.slow = 0;
        this.pending = { dir: -1, from: this.level, before: median };
        return this._set(this.level + 1);
      }
      return false;
    }
    this.slow = 0;
    if (median <= SMOOTH_MS && this.level > 0) {
      this.smoothMs += dur;
      if (this.smoothMs >= this.upWait) {
        this.smoothMs = 0;
        this.pending = { dir: 1, from: this.level };
        return this._set(this.level - 1);
      }
    } else {
      this.smoothMs = 0;
    }
    return false;
  }

  _set(level) {
    level = clampLevel(level);
    if (level === this.level) return false;
    this.level = level;
    this.settle = 1;
    if (this.onChange) this.onChange(this.level, this.scale);
    return true;
  }
}

function clampLevel(l) {
  l = Math.round(+l || 0);
  return l < 0 ? 0 : l > SCALE_STEPS.length - 1 ? SCALE_STEPS.length - 1 : l;
}

function medianOf(a) {
  const s = a.slice().sort((x, y) => x - y);
  const n = s.length;
  return n % 2 ? s[(n - 1) >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
