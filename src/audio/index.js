// Toyz Race audio: everything is synthesised with WebAudio, no files.
// All methods are safe no-ops before unlock() and in environments without AudioContext (node).

import { SOUNDS, setSynthRate } from './sfx.js';
import { createMusic } from './music.js';

export const SOUND_NAMES = Object.keys(SOUNDS);

const clamp01 = (v, d) => (typeof v === 'number' && isFinite(v) ? Math.min(1, Math.max(0, v)) : d);

// Rolling noise per surface: [filter type, frequency, Q, gain at full speed]. Unknown kinds get a light rumble.
const SURFACES = {
  sand: ['bandpass', 3100, 0.6, 0.12],
  salt: ['bandpass', 3600, 0.7, 0.11],
  sugar: ['bandpass', 3900, 0.7, 0.1],
  snow: ['bandpass', 2300, 0.5, 0.09],
  ice: ['bandpass', 5600, 2.2, 0.05],
  wetfloor: ['highpass', 4200, 0.6, 0.05],
  mud: ['lowpass', 420, 1.4, 0.2],
  spill: ['lowpass', 620, 1.2, 0.15],
  carpet: ['lowpass', 900, 0.5, 0.1],
  grass: ['bandpass', 1500, 0.5, 0.1],
  pebble: ['bandpass', 1200, 0.9, 0.14],
  default: ['bandpass', 700, 0.5, 0.04],
};

export function createAudio() {
  let ctx = null;
  let master = null, muteGain = null, musicBus = null, sfxBus = null, noiseBuf = null;
  let music = null;
  let engine = null;
  let skid = null;
  let wind = null;
  let surf = null;
  let slowLp = null;
  let windAmt = 0;
  let surfKind = null, surfAmt = 0;
  let timeScale = 1;
  let intensity = 1;

  const vol = { master: 0.8, music: 0.6, sfx: 0.9 };
  let muted = false;
  let wantMusic = null;
  const eng = { rpm: 0, throttle: 0, active: false };
  let skidAmt = 0;
  const lastPlayed = {};

  const AC = () => (typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null);

  function ramp(param, value, tc = 0.05) {
    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, tc);
  }

  function build() {
    // buses: (music | sfx) -> master -> mute -> compressor (limiter-ish) -> out
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 8;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    comp.connect(ctx.destination);
    muteGain = ctx.createGain();
    muteGain.gain.value = muted ? 0 : 1;
    muteGain.connect(comp);
    // slow motion low-pass (wide open at normal speed)
    slowLp = ctx.createBiquadFilter();
    slowLp.type = 'lowpass';
    slowLp.Q.value = 0.4;
    slowLp.frequency.value = 20000;
    slowLp.connect(muteGain);
    master = ctx.createGain();
    master.gain.value = vol.master;
    master.connect(slowLp);
    musicBus = ctx.createGain();
    musicBus.gain.value = vol.music;
    musicBus.connect(master);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = vol.sfx;
    sfxBus.connect(master);

    // shared white noise
    const len = Math.floor(ctx.sampleRate * 2);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    buildEngine();
    buildSkid();
    buildWind();
    buildSurface();
    music = createMusic(ctx, musicBus, noiseBuf);
    music.setIntensity(intensity);
    applyWind();
    applySurface();
    applyTimeScale(true);
  }

  // ---- electric RC motor: two detuned saws (motor hum), a high triangle (gear whine) and band-passed
  //      noise (brush/gear grit), through a low-pass that opens with rpm and throttle.
  function buildEngine() {
    const out = ctx.createGain();
    out.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    lp.Q.value = 0.8;
    lp.connect(out);
    out.connect(sfxBus);

    const mk = (type, gain) => {
      const o = ctx.createOscillator();
      o.type = type;
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g);
      g.connect(lp);
      o.start();
      return { o, g };
    };
    const a = mk('sawtooth', 0.3);
    const b = mk('sawtooth', 0.22);
    const whine = mk('triangle', 0.0);
    const sub = mk('square', 0.1);

    const ns = ctx.createBufferSource();
    ns.buffer = noiseBuf;
    ns.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.Q.value = 2.2;
    nf.frequency.value = 900;
    const ng = ctx.createGain();
    ng.gain.value = 0;
    ns.connect(nf);
    nf.connect(ng);
    ng.connect(out);
    ns.start();

    // gentle wobble so the tone never sits perfectly still
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 11;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 2.5;
    lfo.connect(lfoG);
    lfoG.connect(a.o.frequency);
    lfoG.connect(b.o.frequency);
    lfo.start();

    engine = { out, lp, a, b, whine, sub, nf, ng, ns };
    applyEngine();
  }

  function applyEngine() {
    if (!engine) return;
    const rpm = eng.rpm;
    const th = eng.throttle;
    const f = 70 + rpm * rpm * 150 + rpm * 190; // ~70..410 Hz
    ramp(engine.a.o.frequency, f, 0.06);
    ramp(engine.b.o.frequency, f * 1.012 + 1.5, 0.06);
    ramp(engine.sub.o.frequency, f * 0.5, 0.06);
    ramp(engine.whine.o.frequency, f * 4.02, 0.06);
    ramp(engine.whine.g.gain, 0.03 + rpm * 0.16 + th * 0.05, 0.08);
    ramp(engine.lp.frequency, 500 + rpm * 2300 + th * 900, 0.08);
    ramp(engine.nf.frequency, 600 + rpm * 3200, 0.08);
    ramp(engine.ng.gain, eng.active ? 0.01 + rpm * 0.035 + th * 0.02 : 0, 0.1);
    ramp(engine.out.gain, eng.active ? 0.035 + rpm * 0.05 + th * 0.055 : 0, eng.active ? 0.08 : 0.15);
  }

  function buildSkid() {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1700;
    bp.Q.value = 4.5;
    const bp2 = ctx.createBiquadFilter();
    bp2.type = 'peaking';
    bp2.frequency.value = 2600;
    bp2.Q.value = 3;
    bp2.gain.value = 8;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(bp);
    bp.connect(bp2);
    bp2.connect(g);
    g.connect(sfxBus);
    src.start();
    skid = { bp, g, src };
    applySkid();
  }

  // ---- air rush: band-passed noise whose centre climbs with the amount, with a slow gust wobble
  function buildWind() {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.loopStart = 0.37; // not in step with the other noise loops
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 500;
    bp.Q.value = 0.9;
    const hs = ctx.createBiquadFilter();
    hs.type = 'highshelf';
    hs.frequency.value = 3500;
    hs.gain.value = -9;
    const g = ctx.createGain();
    g.gain.value = 0;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.43;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0;
    lfo.connect(lfoG);
    lfoG.connect(bp.frequency);
    src.connect(bp);
    bp.connect(hs);
    hs.connect(g);
    g.connect(sfxBus);
    src.start();
    lfo.start();
    wind = { src, bp, g, lfoG };
  }

  function applyWind() {
    if (!wind) return;
    const a = windAmt;
    ramp(wind.g.gain, a * a * 0.32, 0.12);
    ramp(wind.bp.frequency, 420 + a * 1500, 0.15);
    ramp(wind.lfoG.gain, 60 + a * 260, 0.2);
  }

  // ---- rolling noise coloured by the surface under the wheels
  function buildSurface() {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.loopStart = 0.91;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 700;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f);
    f.connect(g);
    g.connect(sfxBus);
    src.start();
    surf = { src, f, g, kind: null };
  }

  function applySurface() {
    if (!surf) return;
    if (!surfKind || surfAmt <= 0) { ramp(surf.g.gain, 0, 0.09); return; }
    const def = SURFACES[surfKind] || SURFACES.default;
    if (surf.kind !== surfKind) {
      surf.kind = surfKind;
      surf.f.type = def[0];
      surf.f.Q.value = def[2];
      ramp(surf.f.frequency, def[1], 0.03);
    }
    ramp(surf.g.gain, def[3] * (0.25 + 0.75 * surfAmt) * surfAmt, 0.09);
  }

  // ---- slow motion: everything sinks in pitch and gets duller, then comes back
  function applyTimeScale(now) {
    if (!ctx) return;
    const s = timeScale;
    const k = (s - 0.2) / 0.8; // 0 at the slowest, 1 at normal speed
    const cents = 1200 * Math.log2(s) * 0.55;
    const tc = now ? 0.01 : 0.09;
    ramp(slowLp.frequency, s >= 0.995 ? 20000 : 650 + 13000 * Math.pow(k, 2.2), tc);
    setSynthRate(ctx, s >= 0.995 ? 0 : cents, s >= 0.995 ? 1 : 1 + (1 - s) * 0.9);
    const e = engine;
    ramp(e.a.o.detune, cents, tc);
    ramp(e.b.o.detune, cents, tc);
    ramp(e.sub.o.detune, cents, tc);
    ramp(e.whine.o.detune, cents, tc);
    const pr = 0.45 + 0.55 * s;
    ramp(e.ns.playbackRate, pr, tc);
    ramp(skid.src.playbackRate, pr, tc);
    ramp(wind.src.playbackRate, pr, tc);
    ramp(surf.src.playbackRate, pr, tc);
    music.setTimeScale(s);
  }

  function applySkid() {
    if (!skid) return;
    ramp(skid.g.gain, skidAmt * skidAmt * 0.3, 0.07);
    ramp(skid.bp.frequency, 1300 + skidAmt * 900, 0.1);
  }

  return {
    unlock() {
      const Ctor = AC();
      if (!Ctor) return;
      if (!ctx) {
        try {
          ctx = new Ctor({ latencyHint: 'interactive' });
          build();
        } catch (e) {
          ctx = null;
          return;
        }
      }
      if (ctx.state === 'suspended') {
        const p = ctx.resume();
        if (p && p.catch) p.catch(() => {});
      }
      if (wantMusic && music && music.kind !== wantMusic) music.start(wantMusic);
    },

    /** @param {{ master?: number, music?: number, sfx?: number }} [volumes] */
    setVolumes({ master: m, music: mu, sfx: s } = {}) {
      vol.master = clamp01(m, vol.master);
      vol.music = clamp01(mu, vol.music);
      vol.sfx = clamp01(s, vol.sfx);
      if (!ctx) return;
      ramp(master.gain, vol.master);
      ramp(musicBus.gain, vol.music);
      ramp(sfxBus.gain, vol.sfx);
    },

    setEngine({ rpm = 0, throttle = 0, active = false } = {}) {
      eng.rpm = clamp01(rpm, 0);
      eng.throttle = clamp01(Math.abs(throttle), 0);
      eng.active = !!active;
      if (ctx) applyEngine();
    },

    setSkid(amount) {
      const a = clamp01(amount, 0);
      if (a === skidAmt) return;
      skidAmt = a;
      if (ctx) applySkid();
    },

    /** opts: { volume 0..1, tier } — tier picks the variant of the sounds that have one (see sfx.js) */
    play(name, opts) {
      const volume = opts && opts.volume != null ? opts.volume : 1;
      if (!ctx || ctx.state === 'closed') return; // a suspended context simply plays on resume
      const s = SOUNDS[name];
      if (!s) return;
      const now = ctx.currentTime;
      if (lastPlayed[name] != null && now - lastPlayed[name] < s.gap) return;
      lastPlayed[name] = now;
      const v = clamp01(volume, 1);
      if (v <= 0) return;
      try {
        s.fn(ctx, sfxBus, noiseBuf, now + 0.005, v, opts);
      } catch (e) { /* never let a sound break the game loop */ }
    },

    startMusic(kind) {
      wantMusic = kind === 'race' ? 'race' : 'menu';
      if (ctx && music) music.start(wantMusic);
    },

    stopMusic() {
      wantMusic = null;
      intensity = 1; // every race starts at the normal level
      if (ctx && music) { music.stop(); music.setIntensity(1); }
    },

    /** 0 = held back, 1 = normal race, 2 = final lap (faster + an extra layer). Race loop only; stopMusic() resets to 1. */
    setMusicIntensity(level) {
      const l = level >= 2 ? 2 : level <= 0 ? 0 : 1;
      if (l === intensity) return;
      intensity = l;
      if (ctx && music) music.setIntensity(l);
    },

    /** air rush, 0..1 (cheap to call every frame) */
    setWind(amount) {
      const a = clamp01(amount, 0);
      if (a === windAmt || (Math.abs(a - windAmt) < 0.015 && a > 0 && a < 1)) return;
      windAmt = a;
      if (ctx) applyWind();
    },

    /** rolling noise of the surface under the wheels: kind null | 'sand' | 'ice' | 'mud' | ..., amount 0..1 (speed) */
    setSurface(kind, amount) {
      const k = kind || null;
      const a = k ? clamp01(amount, 0) : 0;
      if (k === surfKind && (a === surfAmt || (Math.abs(a - surfAmt) < 0.02 && a > 0 && a < 1))) return;
      surfKind = k;
      surfAmt = a;
      if (ctx) applySurface();
    },

    /** slow motion, 0.2..1 (1 = normal): pitch, filter and music tempo follow smoothly */
    setTimeScale(s) {
      const v = typeof s === 'number' && isFinite(s) ? Math.min(1, Math.max(0.2, s)) : 1;
      if (v === timeScale || (Math.abs(v - timeScale) < 0.01 && v < 1)) return;
      timeScale = v;
      applyTimeScale(false);
    },

    setMuted(m) {
      muted = !!m;
      if (ctx) ramp(muteGain.gain, muted ? 0 : 1, 0.03);
    },

    // ---- extras beyond the contract
    isMuted: () => muted,
    isUnlocked: () => !!ctx && ctx.state === 'running',
    get context() { return ctx; },
  };
}
