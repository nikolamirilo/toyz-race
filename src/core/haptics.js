// Phone vibration + gamepad rumble behind one call. Everything is best effort: unsupported APIs are skipped.
//   haptics.pulse(strength 0..1, ms)    — a short knock (hits, landings, boosts)
// Phones only buzz on a user-activated page and have no strength control, so weak pulses are dropped there.

export function createHaptics() {
  let enabled = true;
  let lastPhone = 0;
  const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

  function pads() {
    try { return typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []; } catch (e) { return []; }
  }

  return {
    get enabled() { return enabled; },
    set enabled(v) { enabled = !!v; if (!enabled) this.stop(); },
    pulse(strength = 0.5, ms = 60) {
      if (!enabled || !(strength > 0)) return;
      const s = Math.min(1, strength);
      for (const pad of pads()) {
        const act = pad && pad.connected && pad.vibrationActuator;
        if (!act || typeof act.playEffect !== 'function') continue;
        try {
          act.playEffect('dual-rumble', {
            duration: Math.round(ms), startDelay: 0,
            strongMagnitude: Math.min(1, s * s * 1.1), weakMagnitude: Math.min(1, 0.25 + s * 0.75),
          }).catch(() => {});
        } catch (e) { /* not allowed */ }
      }
      if (canVibrate && s >= 0.3) {
        const now = performance.now();
        if (now - lastPhone < 90) return;
        lastPhone = now;
        try { navigator.vibrate(Math.round(Math.min(120, ms * (0.6 + s * 0.6)))); } catch (e) { /* ignore */ }
      }
    },
    stop() {
      for (const pad of pads()) {
        const act = pad && pad.vibrationActuator;
        try { if (act && act.reset) act.reset().catch(() => {}); } catch (e) { /* ignore */ }
      }
      if (canVibrate) try { navigator.vibrate(0); } catch (e) { /* ignore */ }
    },
  };
}
