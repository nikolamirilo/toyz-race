// Synthesised one-shot sound effects. Every sound is a small function (ctx, out, noiseBuffer, t, v, opts) that schedules
// a handful of oscillators / noise bursts starting at time t with overall volume v. `opts` is whatever the caller
// passed to audio.play(name, opts) — e.g. { tier } for sounds whose pitch rises with a level.

// Slow motion (audio.setTimeScale): every new voice of a context is detuned and stretched by this much.
const RATE = new WeakMap(); // AudioContext -> { detune (cents), stretch (duration factor) }
export function setSynthRate(ctx, detune, stretch) {
  if (!detune && stretch === 1) RATE.delete(ctx);
  else RATE.set(ctx, { detune, stretch });
}

/** Oscillator with pitch sweep and a percussive envelope. */
export function tone(ctx, out, { type = 'sine', f = 440, f2 = 0, t = 0, dur = 0.15, vol = 0.2, attack = 0.004, lp = 0 }) {
  const rate = RATE.get(ctx);
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  if (rate) {
    o.detune.value = rate.detune;
    dur *= rate.stretch;
  }
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2 > 0) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  if (lp > 0) {
    const fl = ctx.createBiquadFilter();
    fl.type = 'lowpass';
    fl.frequency.value = lp;
    o.connect(fl);
    fl.connect(g);
  } else {
    o.connect(g);
  }
  g.connect(out);
  o.start(t);
  o.stop(t + dur + 0.03);
  return o;
}

/** Filtered noise burst with optional filter sweep. */
export function noise(ctx, out, buffer, { t = 0, dur = 0.2, vol = 0.2, type = 'bandpass', f = 1000, f2 = 0, q = 1, attack = 0.003 }) {
  const rate = RATE.get(ctx);
  if (rate) {
    const k = Math.pow(2, rate.detune / 1200);
    f *= k;
    f2 *= k;
    dur *= rate.stretch;
  }
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.loop = true;
  const fl = ctx.createBiquadFilter();
  fl.type = type;
  fl.Q.value = q;
  fl.frequency.setValueAtTime(f, t);
  if (f2 > 0) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(fl);
  fl.connect(g);
  g.connect(out);
  s.start(t, Math.random() * 1.5);
  s.stop(t + dur + 0.03);
}

const N = (m) => 440 * Math.pow(2, (m - 69) / 12); // midi -> Hz

/** Soft bell-ish note: sine + quiet octave partial. */
function bell(ctx, out, t, midi, dur, vol) {
  tone(ctx, out, { type: 'sine', f: N(midi), t, dur, vol });
  tone(ctx, out, { type: 'triangle', f: N(midi + 12), t, dur: dur * 0.6, vol: vol * 0.35 });
}

/** Bright but rounded synth-brass note for fanfares. */
function brass(ctx, out, t, midi, dur, vol) {
  tone(ctx, out, { type: 'sawtooth', f: N(midi), t, dur, vol: vol * 0.6, attack: 0.015, lp: 2600 });
  tone(ctx, out, { type: 'square', f: N(midi) * 1.004, t, dur, vol: vol * 0.3, attack: 0.015, lp: 1800 });
}

const tierOf = (o, max, d = 1) => Math.min(max, Math.max(1, Math.round((o && o.tier) || d)));

// name -> { gap: min seconds between retriggers, fn(ctx, out, noiseBuffer, t, v, opts) }
export const SOUNDS = {
  'ui-move': { gap: 0.03, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'triangle', f: 720, f2: 940, t, dur: 0.06, vol: 0.16 * v });
  } },
  'ui-select': { gap: 0.05, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'triangle', f: N(76), t, dur: 0.09, vol: 0.2 * v });
    tone(ctx, out, { type: 'triangle', f: N(83), t: t + 0.07, dur: 0.16, vol: 0.2 * v });
    tone(ctx, out, { type: 'sine', f: N(95), t: t + 0.07, dur: 0.12, vol: 0.06 * v });
  } },
  'ui-back': { gap: 0.05, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'triangle', f: N(76), t, dur: 0.08, vol: 0.18 * v });
    tone(ctx, out, { type: 'triangle', f: N(69), t: t + 0.06, dur: 0.14, vol: 0.18 * v });
  } },
  count: { gap: 0.1, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'square', f: N(69), t, dur: 0.22, vol: 0.14 * v, lp: 1800 });
    tone(ctx, out, { type: 'sine', f: N(69), t, dur: 0.28, vol: 0.22 * v });
  } },
  go: { gap: 0.1, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'square', f: N(81), t, dur: 0.6, vol: 0.13 * v, lp: 2600 });
    tone(ctx, out, { type: 'sine', f: N(81), t, dur: 0.7, vol: 0.22 * v });
    tone(ctx, out, { type: 'triangle', f: N(88), t, dur: 0.6, vol: 0.12 * v });
    noise(ctx, out, nb, { t, dur: 0.35, vol: 0.06 * v, type: 'highpass', f: 5000 });
  } },
  pickup: { gap: 0.05, fn(ctx, out, nb, t, v) {
    [84, 88, 91, 96].forEach((m, i) => bell(ctx, out, t + i * 0.055, m, 0.2, 0.17 * v));
  } },
  boost: { gap: 0.15, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 0.75, vol: 0.22 * v, f: 500, f2: 5200, q: 1.4, attack: 0.05 });
    tone(ctx, out, { type: 'sawtooth', f: 160, f2: 880, t, dur: 0.55, vol: 0.12 * v, attack: 0.03, lp: 2400 });
    tone(ctx, out, { type: 'sine', f: 320, f2: 1760, t, dur: 0.5, vol: 0.08 * v, attack: 0.03 });
  } },
  fire: { gap: 0.06, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'square', f: 980, f2: 190, t, dur: 0.2, vol: 0.16 * v, lp: 3200 });
    noise(ctx, out, nb, { t, dur: 0.12, vol: 0.14 * v, f: 2400, f2: 700, q: 0.8 });
    tone(ctx, out, { type: 'sine', f: 180, f2: 70, t, dur: 0.14, vol: 0.2 * v });
  } },
  explosion: { gap: 0.08, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 0.75, vol: 0.4 * v, type: 'lowpass', f: 2600, f2: 180, q: 0.5 });
    tone(ctx, out, { type: 'sine', f: 130, f2: 38, t, dur: 0.55, vol: 0.45 * v });
    tone(ctx, out, { type: 'triangle', f: 310, f2: 60, t, dur: 0.22, vol: 0.18 * v });
    noise(ctx, out, nb, { t: t + 0.02, dur: 0.14, vol: 0.14 * v, type: 'highpass', f: 3500 });
  } },
  zap: { gap: 0.08, fn(ctx, out, nb, t, v) {
    const o = tone(ctx, out, { type: 'sawtooth', f: 1500, t, dur: 0.42, vol: 0.13 * v, lp: 4200 });
    for (let i = 0; i < 12; i++) o.frequency.setValueAtTime((i % 2 ? 620 : 1500) * (1 - i * 0.045), t + i * 0.032);
    tone(ctx, out, { type: 'square', f: 2400, f2: 300, t, dur: 0.35, vol: 0.05 * v, lp: 5000 });
    noise(ctx, out, nb, { t, dur: 0.3, vol: 0.08 * v, type: 'highpass', f: 4200 });
  } },
  splat: { gap: 0.08, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 0.3, vol: 0.3 * v, type: 'lowpass', f: 1500, f2: 240, q: 2 });
    tone(ctx, out, { type: 'sine', f: 340, f2: 70, t, dur: 0.22, vol: 0.26 * v });
    tone(ctx, out, { type: 'sine', f: 190, f2: 420, t: t + 0.13, dur: 0.1, vol: 0.14 * v });
  } },
  crash: { gap: 0.09, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 0.32, vol: 0.32 * v, f: 1300, f2: 400, q: 0.7 });
    tone(ctx, out, { type: 'sine', f: 120, f2: 48, t, dur: 0.25, vol: 0.36 * v });
    tone(ctx, out, { type: 'square', f: 420, f2: 150, t, dur: 0.07, vol: 0.08 * v, lp: 1800 });
  } },
  bump: { gap: 0.07, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'sine', f: 170, f2: 72, t, dur: 0.13, vol: 0.3 * v });
    noise(ctx, out, nb, { t, dur: 0.07, vol: 0.12 * v, type: 'lowpass', f: 1400 });
  } },
  // a light prop punted away: rubbery plastic boing
  kick: { gap: 0.06, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'triangle', f: 520, f2: 180, t, dur: 0.16, vol: 0.22 * v });
    tone(ctx, out, { type: 'sine', f: 260, f2: 620, t: t + 0.03, dur: 0.12, vol: 0.12 * v });
    noise(ctx, out, nb, { t, dur: 0.05, vol: 0.1 * v, type: 'bandpass', f: 2400, q: 1.2 });
  } },
  // leaving a ramp lip: rising whoosh
  jump: { gap: 0.25, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 0.45, vol: 0.16 * v, type: 'bandpass', f: 500, f2: 2600, q: 0.9, attack: 0.05 });
    tone(ctx, out, { type: 'sine', f: 220, f2: 520, t, dur: 0.3, vol: 0.12 * v, attack: 0.02 });
  } },
  lap: { gap: 0.2, fn(ctx, out, nb, t, v) {
    bell(ctx, out, t, 88, 0.3, 0.2 * v);
    bell(ctx, out, t + 0.12, 93, 0.5, 0.2 * v);
  } },
  'final-lap': { gap: 0.3, fn(ctx, out, nb, t, v) {
    for (let k = 0; k < 2; k++) {
      [81, 85, 88].forEach((m, i) => {
        tone(ctx, out, { type: 'square', f: N(m), t: t + k * 0.3 + i * 0.075, dur: 0.11, vol: 0.11 * v, lp: 3000 });
        tone(ctx, out, { type: 'sine', f: N(m), t: t + k * 0.3 + i * 0.075, dur: 0.14, vol: 0.14 * v });
      });
    }
    bell(ctx, out, t + 0.6, 93, 0.6, 0.18 * v);
  } },
  finish: { gap: 0.5, fn(ctx, out, nb, t, v) {
    [[72, 0, 0.16], [76, 0.14, 0.16], [79, 0.28, 0.16], [84, 0.42, 0.7]].forEach(([m, d, len]) => brass(ctx, out, t + d, m, len, 0.2 * v));
    brass(ctx, out, t + 0.42, 76, 0.7, 0.12 * v);
    noise(ctx, out, nb, { t: t + 0.42, dur: 0.5, vol: 0.05 * v, type: 'highpass', f: 6000 });
  } },
  win: { gap: 0.5, fn(ctx, out, nb, t, v) {
    const seq = [[72, 0, 0.14], [72, 0.15, 0.1], [72, 0.26, 0.1], [76, 0.38, 0.2], [79, 0.6, 0.2], [76, 0.82, 0.12], [79, 0.95, 0.14], [84, 1.1, 1.0]];
    seq.forEach(([m, d, len]) => brass(ctx, out, t + d, m, len, 0.2 * v));
    [[60, 0.38, 0.4], [64, 0.6, 0.4], [67, 1.1, 1.0], [76, 1.1, 1.0], [48, 1.1, 1.0]].forEach(([m, d, len]) => brass(ctx, out, t + d, m, len, 0.1 * v));
    [1.1, 1.2, 1.3, 1.42].forEach((d, i) => bell(ctx, out, t + d, 96 + [0, 4, 7, 12][i], 0.5, 0.08 * v));
    noise(ctx, out, nb, { t: t + 1.1, dur: 0.9, vol: 0.05 * v, type: 'highpass', f: 6000 });
  } },
  // ---------------------------------------------------------------- "game feel" one-shots (CONTRACT-FEEL.md 5.4)
  // drift charge reached a tier: a spark "ting" that climbs with opts.tier (1 blue, 2 orange, 3 pink)
  'drift-tier': { gap: 0.05, fn(ctx, out, nb, t, v, o) {
    const tier = tierOf(o, 3);
    const m = [79, 84, 89][tier - 1];
    tone(ctx, out, { type: 'square', f: N(m), t, dur: 0.07, vol: 0.1 * v, lp: 4200 });
    tone(ctx, out, { type: 'triangle', f: N(m + 7), t: t + 0.045, dur: 0.16, vol: 0.17 * v });
    if (tier === 3) tone(ctx, out, { type: 'sine', f: N(m + 12), t: t + 0.09, dur: 0.22, vol: 0.12 * v });
    noise(ctx, out, nb, { t, dur: 0.06 + tier * 0.02, vol: 0.06 * v, type: 'highpass', f: 6000 });
  } },
  // drift released into a boost: tyre chirp + a kick that is bigger with the tier
  'drift-boost': { gap: 0.12, fn(ctx, out, nb, t, v, o) {
    const tier = tierOf(o, 3);
    const len = 0.3 + tier * 0.12;
    noise(ctx, out, nb, { t, dur: 0.09, vol: 0.14 * v, f: 2400, q: 4 });
    noise(ctx, out, nb, { t: t + 0.03, dur: len, vol: (0.12 + tier * 0.04) * v, f: 700, f2: 3600 + tier * 600, q: 1.3, attack: 0.03 });
    tone(ctx, out, { type: 'sawtooth', f: 200, f2: 520 + tier * 200, t: t + 0.03, dur: len * 0.8, vol: 0.1 * v, attack: 0.02, lp: 2600 });
    tone(ctx, out, { type: 'sine', f: 90, f2: 50, t: t + 0.03, dur: 0.16, vol: 0.2 * v });
  } },
  // slipstream caught: soft rising air
  draft: { gap: 0.4, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 0.55, vol: 0.1 * v, f: 800, f2: 2300, q: 2.2, attack: 0.16 });
    tone(ctx, out, { type: 'sine', f: 420, f2: 640, t, dur: 0.4, vol: 0.05 * v, attack: 0.1 });
  } },
  // slingshot out of the slipstream: whistle + whoosh
  sling: { gap: 0.2, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'sine', f: 520, f2: 1900, t, dur: 0.28, vol: 0.13 * v, attack: 0.02 });
    tone(ctx, out, { type: 'triangle', f: 260, f2: 950, t, dur: 0.28, vol: 0.08 * v, attack: 0.02 });
    noise(ctx, out, nb, { t: t + 0.05, dur: 0.5, vol: 0.18 * v, f: 900, f2: 4800, q: 1.2, attack: 0.06 });
  } },
  // rocket start: opts.tier 1 = good, 2 = perfect (default)
  'start-boost': { gap: 0.3, fn(ctx, out, nb, t, v, o) {
    const tier = tierOf(o, 2, 2);
    tone(ctx, out, { type: 'sine', f: 140, f2: 46, t, dur: 0.3, vol: 0.4 * v });
    noise(ctx, out, nb, { t, dur: 0.5 + tier * 0.2, vol: 0.24 * v, f: 420, f2: 5600, q: 1.2, attack: 0.02 });
    tone(ctx, out, { type: 'sawtooth', f: 150, f2: 700 + tier * 260, t, dur: 0.45 + tier * 0.12, vol: 0.13 * v, attack: 0.02, lp: 2800 });
    if (tier === 2) [84, 88, 91, 96].forEach((m, i) => bell(ctx, out, t + 0.1 + i * 0.05, m, 0.22, 0.11 * v));
  } },
  // held the throttle too long on the grid: wheelspin squeal and a bogged-down motor
  burnout: { gap: 0.3, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 0.75, vol: 0.2 * v, f: 1900, f2: 1400, q: 6, attack: 0.03 });
    noise(ctx, out, nb, { t, dur: 0.75, vol: 0.1 * v, f: 2900, f2: 2300, q: 8, attack: 0.03 });
    tone(ctx, out, { type: 'sawtooth', f: 150, f2: 70, t, dur: 0.7, vol: 0.14 * v, lp: 900 });
  } },
  // one air rotation completed: opts.tier = rotations chained so far (pitch climbs)
  trick: { gap: 0.08, fn(ctx, out, nb, t, v, o) {
    const up = (tierOf(o, 6) - 1) * 2;
    noise(ctx, out, nb, { t, dur: 0.2, vol: 0.12 * v, f: 700, f2: 2800, q: 1.4, attack: 0.03 });
    tone(ctx, out, { type: 'triangle', f: N(76 + up), t: t + 0.03, dur: 0.08, vol: 0.16 * v });
    tone(ctx, out, { type: 'triangle', f: N(83 + up), t: t + 0.09, dur: 0.16, vol: 0.17 * v });
    tone(ctx, out, { type: 'sine', f: N(88 + up), t: t + 0.09, dur: 0.14, vol: 0.07 * v });
  } },
  // tricks landed cleanly: thump + a bright major stab
  'trick-land': { gap: 0.15, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'sine', f: 150, f2: 60, t, dur: 0.16, vol: 0.3 * v });
    [72, 76, 79, 84].forEach((m, i) => {
      tone(ctx, out, { type: 'square', f: N(m), t: t + 0.02 + i * 0.012, dur: 0.24, vol: 0.06 * v, lp: 3200 });
      tone(ctx, out, { type: 'sine', f: N(m + 12), t: t + 0.02 + i * 0.012, dur: 0.3, vol: 0.07 * v });
    });
    noise(ctx, out, nb, { t: t + 0.02, dur: 0.3, vol: 0.1 * v, f: 1200, f2: 5000, q: 1, attack: 0.02 });
  } },
  // landed mid-rotation: a wobbly "wah-waah" and a thud
  'trick-fail': { gap: 0.2, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'sine', f: 130, f2: 50, t, dur: 0.2, vol: 0.32 * v });
    noise(ctx, out, nb, { t, dur: 0.12, vol: 0.16 * v, type: 'lowpass', f: 1600 });
    tone(ctx, out, { type: 'sawtooth', f: N(64), f2: N(61), t: t + 0.08, dur: 0.2, vol: 0.13 * v, lp: 1500, attack: 0.02 });
    tone(ctx, out, { type: 'sawtooth', f: N(60), f2: N(53), t: t + 0.3, dur: 0.38, vol: 0.13 * v, lp: 1200, attack: 0.02 });
  } },
  // through a hoop: glassy ring
  hoop: { gap: 0.1, fn(ctx, out, nb, t, v) {
    [88, 93, 100].forEach((m, i) => bell(ctx, out, t + i * 0.04, m, 0.5, 0.15 * v));
    tone(ctx, out, { type: 'sine', f: N(105), t: t + 0.1, dur: 0.6, vol: 0.05 * v });
    noise(ctx, out, nb, { t, dur: 0.4, vol: 0.06 * v, type: 'highpass', f: 6500, attack: 0.02 });
  } },
  // something big rushes past (hazard near miss, a paw swinging, a car flying by)
  whoosh: { gap: 0.12, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 0.2, vol: 0.2 * v, f: 420, f2: 2800, q: 1, attack: 0.08 });
    noise(ctx, out, nb, { t: t + 0.16, dur: 0.32, vol: 0.2 * v, f: 2800, f2: 380, q: 1, attack: 0.02 });
  } },
  // Big Paw is coming: a toy-cat "mrrow" over a low rumble
  'paw-warn': { gap: 0.3, fn(ctx, out, nb, t, v) {
    const o = tone(ctx, out, { type: 'sawtooth', f: 430, t, dur: 0.55, vol: 0.14 * v, attack: 0.05, lp: 1900 });
    o.frequency.exponentialRampToValueAtTime(780, t + 0.2);
    o.frequency.exponentialRampToValueAtTime(390, t + 0.55);
    tone(ctx, out, { type: 'square', f: 864, f2: 780, t: t + 0.02, dur: 0.5, vol: 0.03 * v, lp: 2600, attack: 0.06 });
    tone(ctx, out, { type: 'sine', f: 62, t, dur: 0.6, vol: 0.2 * v, attack: 0.08 });
    [0, 0.3].forEach((d) => tone(ctx, out, { type: 'square', f: N(81), t: t + d, dur: 0.1, vol: 0.06 * v, lp: 3000 }));
  } },
  // ... and lands
  'paw-slam': { gap: 0.2, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'sine', f: 120, f2: 30, t, dur: 0.7, vol: 0.55 * v });
    tone(ctx, out, { type: 'triangle', f: 240, f2: 45, t, dur: 0.3, vol: 0.22 * v });
    noise(ctx, out, nb, { t, dur: 0.6, vol: 0.4 * v, type: 'lowpass', f: 2200, f2: 140, q: 0.6 });
    noise(ctx, out, nb, { t: t + 0.01, dur: 0.1, vol: 0.18 * v, type: 'highpass', f: 3000 });
    noise(ctx, out, nb, { t: t + 0.18, dur: 0.5, vol: 0.08 * v, f: 500, f2: 200, q: 0.8, attack: 0.05 });
  } },
  // squashed flat: cartoon squish and a rubbery rebound
  squash: { gap: 0.15, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'sine', f: 620, f2: 90, t, dur: 0.16, vol: 0.26 * v });
    noise(ctx, out, nb, { t, dur: 0.14, vol: 0.16 * v, type: 'lowpass', f: 1800, f2: 300, q: 2 });
    tone(ctx, out, { type: 'triangle', f: 110, f2: 300, t: t + 0.17, dur: 0.16, vol: 0.16 * v, attack: 0.02 });
  } },
  // a row of toy blocks dropped: wooden clatter
  blocks: { gap: 0.15, fn(ctx, out, nb, t, v) {
    [[0, 900], [0.05, 1250], [0.09, 760], [0.15, 1080], [0.2, 840], [0.27, 1180]].forEach(([d, f], i) => {
      tone(ctx, out, { type: 'triangle', f, f2: f * 0.72, t: t + d, dur: 0.055, vol: (0.2 - i * 0.02) * v, attack: 0.001 });
      noise(ctx, out, nb, { t: t + d, dur: 0.025, vol: 0.08 * v, f: 2600, q: 1.5, attack: 0.001 });
    });
  } },
  // Jumbo Juice: inflating
  grow: { gap: 0.3, fn(ctx, out, nb, t, v) {
    const o = tone(ctx, out, { type: 'sawtooth', f: 110, t, dur: 0.75, vol: 0.14 * v, attack: 0.03, lp: 1500 });
    [130, 165, 196, 262, 330, 440].forEach((f, i) => o.frequency.setValueAtTime(f, t + 0.08 + i * 0.09));
    tone(ctx, out, { type: 'sine', f: 55, f2: 110, t, dur: 0.75, vol: 0.22 * v, attack: 0.05 });
    noise(ctx, out, nb, { t, dur: 0.7, vol: 0.07 * v, f: 300, f2: 1600, q: 1.5, attack: 0.2 });
  } },
  // Paper Glider: two paper flaps and a lift
  glide: { gap: 0.3, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 0.07, vol: 0.18 * v, type: 'highpass', f: 3200 });
    noise(ctx, out, nb, { t: t + 0.1, dur: 0.09, vol: 0.18 * v, type: 'highpass', f: 2600 });
    noise(ctx, out, nb, { t: t + 0.16, dur: 0.6, vol: 0.12 * v, f: 600, f2: 1800, q: 1.6, attack: 0.15 });
    tone(ctx, out, { type: 'sine', f: 440, f2: 780, t: t + 0.16, dur: 0.5, vol: 0.07 * v, attack: 0.1 });
  } },
  // Remote Jammer: scrambled radio
  jam: { gap: 0.2, fn(ctx, out, nb, t, v) {
    const o = tone(ctx, out, { type: 'square', f: 900, t, dur: 0.55, vol: 0.09 * v, lp: 3600 });
    [1400, 520, 1900, 310, 1150, 700, 2300, 420, 1600, 260, 980, 560].forEach((f, i) => o.frequency.setValueAtTime(f, t + i * 0.045));
    for (let i = 0; i < 4; i++) noise(ctx, out, nb, { t: t + i * 0.13, dur: 0.07, vol: 0.12 * v, f: 3200 - i * 400, q: 3 });
    tone(ctx, out, { type: 'sawtooth', f: 70, f2: 55, t, dur: 0.5, vol: 0.1 * v, lp: 600 });
  } },
  // the style meter is full
  // the horn (H): one voice per horn cosmetic (o.kind)
  horn: { gap: 0.45, fn(ctx, out, nb, t, v, o) {
    const k = (o && o.kind) || 'horn-beep';
    if (k === 'horn-duck') {
      [0, 0.17].forEach((d) => {
        tone(ctx, out, { type: 'square', f: 880, f2: 1320, t: t + d, dur: 0.11, vol: 0.075 * v, lp: 2600 });
        tone(ctx, out, { type: 'sine', f: 760, f2: 520, t: t + d + 0.06, dur: 0.08, vol: 0.06 * v });
      });
    } else if (k === 'horn-truck') {
      [41, 46, 53].forEach((m) => tone(ctx, out, { type: 'sawtooth', f: N(m), t, dur: 0.8, vol: 0.085 * v, attack: 0.03, lp: 1300 }));
      noise(ctx, out, nb, { t, dur: 0.12, vol: 0.05 * v, type: 'lowpass', f: 400 });
    } else if (k === 'horn-tune') {
      [67, 72, 76, 79, 76, 79].forEach((m, i) => tone(ctx, out, { type: 'square', f: N(m), t: t + i * 0.1, dur: 0.085, vol: 0.065 * v, lp: 3000 }));
    } else if (k === 'horn-siren') {
      tone(ctx, out, { type: 'sawtooth', f: 650, f2: 1150, t, dur: 0.42, vol: 0.065 * v, lp: 2600 });
      tone(ctx, out, { type: 'sawtooth', f: 1150, f2: 650, t: t + 0.42, dur: 0.42, vol: 0.065 * v, lp: 2600 });
    } else {
      [69, 73].forEach((m) => tone(ctx, out, { type: 'square', f: N(m), t, dur: 0.3, vol: 0.07 * v, attack: 0.01, lp: 2200 }));
    }
  } },
  'meter-full': { gap: 0.4, fn(ctx, out, nb, t, v) {
    [72, 79, 84, 91].forEach((m, i) => {
      tone(ctx, out, { type: 'square', f: N(m), t: t + i * 0.07, dur: 0.12, vol: 0.07 * v, lp: 3400 });
      bell(ctx, out, t + i * 0.07, m + 12, 0.3, 0.12 * v);
    });
    tone(ctx, out, { type: 'sine', f: N(103), t: t + 0.28, dur: 0.6, vol: 0.06 * v });
    noise(ctx, out, nb, { t: t + 0.28, dur: 0.5, vol: 0.05 * v, type: 'highpass', f: 7000, attack: 0.05 });
  } },
  // signature power unleashed
  special: { gap: 0.3, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'sine', f: 200, f2: 40, t, dur: 0.45, vol: 0.42 * v });
    tone(ctx, out, { type: 'sawtooth', f: 110, f2: 880, t, dur: 0.5, vol: 0.13 * v, attack: 0.02, lp: 3200 });
    noise(ctx, out, nb, { t, dur: 0.8, vol: 0.22 * v, f: 500, f2: 6000, q: 1.1, attack: 0.04 });
    [60, 67, 72, 76].forEach((m) => brass(ctx, out, t + 0.12, m, 0.7, 0.11 * v));
    [84, 91, 96].forEach((m, i) => bell(ctx, out, t + 0.2 + i * 0.06, m, 0.4, 0.09 * v));
  } },
  // hit by a moving hazard: toy horn + thump
  hazard: { gap: 0.2, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'sine', f: 150, f2: 55, t, dur: 0.2, vol: 0.34 * v });
    noise(ctx, out, nb, { t, dur: 0.14, vol: 0.2 * v, f: 1500, f2: 500, q: 0.8 });
    [[0.04, 370], [0.2, 311]].forEach(([d, f]) => {
      tone(ctx, out, { type: 'square', f, t: t + d, dur: 0.15, vol: 0.1 * v, lp: 2200, attack: 0.01 });
      tone(ctx, out, { type: 'square', f: f * 1.26, t: t + d, dur: 0.15, vol: 0.07 * v, lp: 2200, attack: 0.01 });
    });
  } },
  // put back on the track
  rescue: { gap: 0.3, fn(ctx, out, nb, t, v) {
    [[0, 523], [0.1, 659], [0.2, 880]].forEach(([d, f]) => tone(ctx, out, { type: 'sine', f, f2: f * 1.12, t: t + d, dur: 0.12, vol: 0.16 * v, attack: 0.01 }));
    noise(ctx, out, nb, { t, dur: 0.4, vol: 0.06 * v, f: 1000, f2: 3200, q: 2, attack: 0.1 });
  } },
  // elimination countdown: opts.tier 1..3 = more urgent
  'elim-tick': { gap: 0.1, fn(ctx, out, nb, t, v, o) {
    const k = 1 + (tierOf(o, 3) - 1) * 0.19;
    tone(ctx, out, { type: 'triangle', f: 1250 * k, f2: 820 * k, t, dur: 0.05, vol: 0.2 * v, attack: 0.001 });
    tone(ctx, out, { type: 'sine', f: 880 * k, t, dur: 0.12, vol: 0.12 * v });
    tone(ctx, out, { type: 'sine', f: 110, f2: 70, t, dur: 0.08, vol: 0.14 * v });
  } },
  // a car is knocked out: pop, puff and a short sad slide
  eliminated: { gap: 0.3, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'sine', f: 420, f2: 60, t, dur: 0.12, vol: 0.34 * v });
    noise(ctx, out, nb, { t, dur: 0.3, vol: 0.2 * v, type: 'lowpass', f: 3000, f2: 400, q: 0.7 });
    [[0.14, 67, 64], [0.34, 63, 56]].forEach(([d, a, b]) => tone(ctx, out, { type: 'sawtooth', f: N(a), f2: N(b), t: t + d, dur: d > 0.2 ? 0.45 : 0.2, vol: 0.12 * v, attack: 0.02, lp: 1500 }));
  } },
  // medal earned: opts.tier 1 bronze, 2 silver, 3 gold (default)
  medal: { gap: 0.4, fn(ctx, out, nb, t, v, o) {
    const tier = tierOf(o, 3, 3);
    [79, 84, 88, 91, 96].slice(0, 2 + tier).forEach((m, i) => bell(ctx, out, t + i * 0.08, m, 0.45, 0.15 * v));
    const end = (1 + tier) * 0.08;
    [60, 67, 76].forEach((m) => brass(ctx, out, t + end, m + (tier === 3 ? 0 : -2 * (3 - tier)), 0.6, 0.09 * v));
    noise(ctx, out, nb, { t: t + end, dur: 0.6, vol: 0.05 * v, type: 'highpass', f: 6500, attack: 0.03 });
  } },
  // car / paint unlocked: latch click, then a little fanfare
  unlock: { gap: 0.4, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 0.03, vol: 0.2 * v, f: 3200, q: 2, attack: 0.001 });
    tone(ctx, out, { type: 'triangle', f: 1500, f2: 900, t, dur: 0.04, vol: 0.14 * v, attack: 0.001 });
    noise(ctx, out, nb, { t: t + 0.09, dur: 0.04, vol: 0.22 * v, f: 1800, q: 2, attack: 0.001 });
    [[0.2, 76], [0.3, 83], [0.4, 88], [0.52, 95]].forEach(([d, m]) => bell(ctx, out, t + d, m, 0.4, 0.14 * v));
    [64, 71].forEach((m) => brass(ctx, out, t + 0.52, m, 0.6, 0.1 * v));
  } },
  // mud on the windscreen: a heavy wet double splat
  // the podium: a crowd swell with claps under a short brass call
  podium: { gap: 1, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 2.6, vol: 0.13 * v, f: 900, f2: 1700, q: 0.5, attack: 0.5 });
    noise(ctx, out, nb, { t: t + 0.2, dur: 2.2, vol: 0.06 * v, type: 'highpass', f: 3200, attack: 0.6 });
    for (let i = 0; i < 14; i++) noise(ctx, out, nb, { t: t + 0.25 + i * 0.15 + Math.random() * 0.05, dur: 0.05, vol: 0.07 * v, f: 1900, q: 1.5 });
    [[67, 0, 0.12], [72, 0.13, 0.12], [76, 0.26, 0.12], [79, 0.39, 0.5]].forEach(([m, d, len]) => brass(ctx, out, t + d, m, len, 0.14 * v));
  } },
  // a firework over the podium: a rising whistle, a deep pop and a crackle
  firework: { gap: 0.18, fn(ctx, out, nb, t, v) {
    tone(ctx, out, { type: 'sine', f: 900, f2: 2100, t, dur: 0.32, vol: 0.035 * v });
    noise(ctx, out, nb, { t: t + 0.3, dur: 0.5, vol: 0.2 * v, f: 260, q: 0.7, attack: 0.004 });
    for (let i = 0; i < 9; i++) noise(ctx, out, nb, { t: t + 0.42 + Math.random() * 0.55, dur: 0.03, vol: 0.05 * v, type: 'highpass', f: 2600 + Math.random() * 2000 });
  } },
  // a car picked in the showroom: two blips of the throttle
  rev: { gap: 0.35, fn(ctx, out, nb, t, v) {
    [[0, 0.26, 70, 210], [0.24, 0.5, 80, 300]].forEach(([d, len, f1, f2]) => {
      const o = tone(ctx, out, { type: 'sawtooth', f: f1, t: t + d, dur: len, vol: 0.2 * v, attack: 0.03, lp: 1500 });
      o.frequency.exponentialRampToValueAtTime(f2, t + d + len * 0.45);
      o.frequency.exponentialRampToValueAtTime(f1 * 1.1, t + d + len);
      const o2 = tone(ctx, out, { type: 'square', f: f1 * 0.5, t: t + d, dur: len, vol: 0.1 * v, attack: 0.03, lp: 700 });
      o2.frequency.exponentialRampToValueAtTime(f2 * 0.5, t + d + len * 0.45);
      o2.frequency.exponentialRampToValueAtTime(f1 * 0.55, t + d + len);
      noise(ctx, out, nb, { t: t + d, dur: len, vol: 0.05 * v, type: 'lowpass', f: 500, f2: 1400, q: 0.7, attack: 0.04 });
    });
  } },
  // a new coat of paint: the hiss of a spray can
  spray: { gap: 0.25, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 0.55, vol: 0.16 * v, type: 'highpass', f: 4200, attack: 0.03 });
    noise(ctx, out, nb, { t, dur: 0.5, vol: 0.07 * v, f: 2400, f2: 3400, q: 1.2, attack: 0.03 });
    tone(ctx, out, { type: 'sine', f: 1900, t, dur: 0.03, vol: 0.05 * v });
  } },
  // photo mode: a camera shutter
  shutter: { gap: 0.2, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 0.035, vol: 0.3 * v, type: 'highpass', f: 2500 });
    noise(ctx, out, nb, { t: t + 0.07, dur: 0.05, vol: 0.24 * v, f: 1400, q: 1.4 });
    tone(ctx, out, { type: 'square', f: 180, t, dur: 0.03, vol: 0.08 * v, lp: 900 });
  } },
  mud: { gap: 0.12, fn(ctx, out, nb, t, v) {
    noise(ctx, out, nb, { t, dur: 0.32, vol: 0.34 * v, type: 'lowpass', f: 950, f2: 160, q: 3 });
    tone(ctx, out, { type: 'sine', f: 230, f2: 55, t, dur: 0.22, vol: 0.28 * v });
    noise(ctx, out, nb, { t: t + 0.1, dur: 0.2, vol: 0.2 * v, type: 'lowpass', f: 700, f2: 200, q: 4 });
    tone(ctx, out, { type: 'sine', f: 150, f2: 320, t: t + 0.2, dur: 0.09, vol: 0.1 * v });
  } },
};
