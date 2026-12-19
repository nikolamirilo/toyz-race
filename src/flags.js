// Build-time feature flags.
//
// Values are substituted by Vite's `define` (see vite.config.js), so a disabled feature is
// dead-code-eliminated from the bundle instead of merely hidden: no lobby UI, no WebSocket
// client, no relay endpoint. Flipping a flag therefore needs a rebuild, not a redeploy.
//
// MULTIPLAYER is OPT-IN. With the env var unset — and in plain node, where `define` never runs
// (tests, the UI harness) — it is OFF. Turn it on with:
//
//     VITE_MULTIPLAYER=1 npm run dev        (or: npm run dev:mp)
//     VITE_MULTIPLAYER=1 npm run build      (or: npm run build:mp)
//     VITE_MULTIPLAYER=1 npm run serve      (or: npm run serve:mp)   <- relay for the built game
//
// `typeof` keeps this safe to import outside a Vite build; esbuild still folds the whole
// expression to a literal when the flag IS defined, which is what makes the stripping work.
/* global __MULTIPLAYER__ */
export const MULTIPLAYER = typeof __MULTIPLAYER__ === 'undefined' ? false : __MULTIPLAYER__;

// ONLINE (player profiles and leaderboards, docs/DATABASE.md) is opt-in the same way:
//
//     VITE_ONLINE=1 npm run build           (or: npm run build:online, which turns multiplayer on too)
//
// The flag only decides what is in the bundle. The server offers the API when it has a DATABASE_URL; a game built
// with the flag on a server without a database shows the leaderboards as unavailable.
/* global __ONLINE__ */
export const ONLINE = typeof __ONLINE__ === 'undefined' ? false : __ONLINE__;

/* global __APP_VERSION__, __BUILD_ID__ */
/** "1.1.0 (202611151230)" in a build, "dev" when run outside Vite. */
export const APP_VERSION = typeof __APP_VERSION__ === 'undefined' ? 'dev' : __APP_VERSION__ + ' (' + __BUILD_ID__ + ')';
/** The build's id (a UTC timestamp), the same one the build writes to version.json; 'dev' outside a build. */
export const BUILD_ID = typeof __BUILD_ID__ === 'undefined' ? 'dev' : String(__BUILD_ID__);
