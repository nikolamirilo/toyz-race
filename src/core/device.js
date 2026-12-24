// Lean devices: TV browsers (Samsung Tizen, LG webOS, Android / Google TV, Fire TV ...) and other devices with little
// memory or few CPU cores. Their browsers give a page a few hundred MB and close it when it asks for more, so the game
// starts lighter there (main.js): one track built at boot instead of every one, at most two kept in memory, fewer
// pixels drawn and the phones' lighter effects.
// `?lite=1` / `?lite=0` forces it on or off on any device, and is remembered (localStorage 'toyzrace.lite').

const TV = /SMART-?TV|SmartTV|Tizen|Web0S|webOS|NetCast|BRAVIA|HbbTV|Android TV|GoogleTV|CrKey|\bAFT[A-Z]|Roku|Viera|PhilipsTV|VIDAA|Opera TV|\bDTV\b/i;

function detect() {
  if (typeof navigator === 'undefined') return { tv: false, lean: false };
  const ua = navigator.userAgent || '';
  const tv = TV.test(ua);
  let forced = null;
  try {
    const q = new URLSearchParams(location.search).get('lite');
    if (q === '1' || q === '0') localStorage.setItem('toyzrace.lite', q);
    const s = q || localStorage.getItem('toyzrace.lite');
    if (s === '1') forced = true;
    else if (s === '0') forced = false;
  } catch (e) { /* no storage: detect only */ }
  const nav = /** @type {any} */ (navigator);
  const mem = nav.deviceMemory, cores = nav.hardwareConcurrency;
  const weak = (typeof mem === 'number' && mem <= 2) || (typeof cores === 'number' && cores > 0 && cores <= 2);
  return { tv, lean: forced !== null ? forced : tv || weak };
}

/** @type {{ tv: boolean, lean: boolean }} */
export const device = detect();
