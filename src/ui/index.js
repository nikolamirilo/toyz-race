// Toyz Race UI: menus, HUD, pause and results, built with React (see ./react/).
// See CONTRACT.md ("src/ui/") and CONTRACT-FEEL.md (section 5) for the interface.

import { STORAGE_KEYS, DEFAULT_SETTINGS } from './storage.js';
import { fmtTime, CHAMPIONSHIP_POINTS } from './util.js';
import { createHeadlessUI } from './headless.js';

// The React implementation is JSX, which only the bundler understands. Under Vite this glob is compiled to a plain static
// import of ./react/createUI.jsx; in node (no document) it is never evaluated, so `import('./src/ui/index.js')` works
// there and createUI() hands back the headless UI.
/** @type {((root: HTMLElement, opts: any) => any) | null} */
const reactUI = /** @type {any} */ (typeof document !== 'undefined' ? import.meta.glob('./react/createUI.jsx', { eager: true, import: 'createUI' })['./react/createUI.jsx'] : null);

/** createUI(root, { tracks, cars, items, handlers, progress }) -> ui */
export function createUI(root, opts) {
  return reactUI && root ? reactUI(root, opts) : createHeadlessUI();
}
export { CHAMPIONSHIP_POINTS, STORAGE_KEYS, DEFAULT_SETTINGS };
export const formatTime = fmtTime;
