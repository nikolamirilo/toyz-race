import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { attachRelay, mpInfoMiddleware } from './server/relay.js';
import { createApi, apiDisabled } from './server/api.js';

// ---------------------------------------------------------------- feature flags
// Multiplayer is opt-in at build time. Unset => OFF: the relay is not attached to the dev /
// preview server, and `__MULTIPLAYER__` folds to false so Rollup drops src/net/*, the lobby
// screens and the whole net glue from the bundle. See src/flags.js.
const MULTIPLAYER = /^(1|true|on|yes)$/i.test(String(process.env.VITE_MULTIPLAYER || ''));
console.log(`  toyz-race: multiplayer ${MULTIPLAYER ? 'ON (VITE_MULTIPLAYER set)' : 'OFF (set VITE_MULTIPLAYER=1 to build it in)'}`);
// Online features (profiles, leaderboards) are opt-in the same way: unset => OFF, and `__ONLINE__` folds to false so
// src/online/* and the leaderboard screens are dropped from the bundle. The API they talk to is part of the server
// (server/api.js) and is switched on there by DATABASE_URL, not by this flag. See docs/DATABASE.md.
const ONLINE = /^(1|true|on|yes)$/i.test(String(process.env.VITE_ONLINE || ''));
console.log(`  toyz-race: online ${ONLINE ? 'ON (VITE_ONLINE set)' : 'OFF (set VITE_ONLINE=1 to build it in)'}`);

// One online API per dev / preview server, shared by the API middleware and the relay (which saves races with it).
/** @type {ReturnType<typeof createApi> | null} */
let devApi = null;
const getDevApi = () => (process.env.DATABASE_URL ? (devApi ||= createApi({ databaseUrl: process.env.DATABASE_URL })) : null);

// Multiplayer relay on the same port as the dev / preview server (ws upgrade path /mp, GET /mp/info).
/** @returns {import('vite').Plugin} */
function multiplayerRelay() {
  const wire = (server) => {
    server.middlewares.use(mpInfoMiddleware({ path: '/mp' }));
    const api = getDevApi();
    const online = api ? { authenticate: api.authenticate, onResult: api.recordMatch } : {};
    if (server.httpServer) attachRelay(server.httpServer, { path: '/mp', ...online });
  };
  return {
    name: 'toyz-race-relay',
    configureServer: wire,
    configurePreviewServer: wire,
  };
}

// Dev only: the service worker is OFF in `npm run dev`. But a production build may have been opened on the same
// origin before (npm run serve / preview share localhost ports with dev) and its service worker would keep serving
// the cached build instead of the dev server. So in dev, /sw.js answers with a worker that removes itself.
const SELF_DESTROYING_SW = `// Toyz Race dev: removes a previously installed production service worker.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await self.registration.unregister();
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('workbox-') || k.includes('precache')).map((k) => caches.delete(k)));
    const clients = await self.clients.matchAll({ type: 'window' });
    for (const c of clients) c.navigate(c.url).catch(() => {});
  })());
});
`;
// Mirrors the standalone server: with the flag off, /mp* is a 404 instead of the SPA fallback.
/** @returns {import('vite').Plugin} */
function relayDisabled() {
  const wire = (server) => {
    server.middlewares.use((req, res, next) => {
      const p = (req.url || '').split('?')[0].replace(/\/+$/, '');
      if (p !== '/mp' && !p.startsWith('/mp/')) return next();
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Multiplayer is disabled in this build.');
    });
  };
  return { name: 'toyz-race-relay-disabled', configureServer: wire, configurePreviewServer: wire };
}

// The online API on the same port as the dev / preview server, as server/standalone.js mounts it: with DATABASE_URL
// set it is the real API (migrations run when the server starts), without it /api is a JSON 404.
/** @returns {import('vite').Plugin} */
function onlineApi() {
  const databaseUrl = process.env.DATABASE_URL;
  const wire = async (server) => {
    if (!databaseUrl) {
      server.middlewares.use((req, res, next) => { if (!apiDisabled(req, res)) next(); });
      return;
    }
    const api = /** @type {ReturnType<typeof createApi>} */ (getDevApi());
    server.middlewares.use(api.middleware);
    server.httpServer?.once('close', () => { api.close().catch(() => {}); devApi = null; });
    const ok = await api.start({ wait: 5000 });
    console.log(`  toyz-race: online API on /api - ${ok ? 'database ready' : 'DATABASE NOT REACHABLE, still trying'}`);
  };
  return { name: 'toyz-race-online-api', configureServer: wire, configurePreviewServer: wire };
}

/** @returns {import('vite').Plugin} */
function devServiceWorkerOff() {
  return {
    name: 'toyz-race-dev-sw-off',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if ((req.url || '').split('?')[0] !== '/sw.js') return next();
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(SELF_DESTROYING_SW);
      });
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    // Falsy entries are ignored by Vite: with the flag off the relay is never wired up.
    MULTIPLAYER ? multiplayerRelay() : relayDisabled(),
    onlineApi(),
    devServiceWorkerOff(),
    // Service worker (workbox generateSW) -> dist/sw.js. Registered by src/pwa/register.js in production builds only.
    VitePWA({
      strategies: 'generateSW',
      filename: 'sw.js',
      registerType: 'prompt', // updates download in the background; src/pwa/ decides when to switch (never mid-race)
      injectRegister: false, // src/pwa/register.js does it (virtual:pwa-register)
      manifest: false, // hand-written public/manifest.webmanifest (relative urls, works under any base path)
      devOptions: { enabled: false },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff,woff2,ttf,json,wasm,glb,gltf,bin,mp3,ogg,wav,m4a,jpg,jpeg,webp,avif,ktx2,hdr}'],
        globIgnores: ['screenshots/**'], // only used by the install dialog, not by the game
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024, // the three.js game chunk is ~1 MB
        navigateFallback: 'index.html',
        // Never answer the multiplayer relay (ws upgrade on /mp, GET /mp/info) or the online API from the cache.
        navigateFallbackDenylist: [/\/mp(\/|$)/, /\/api(\/|$)/],
        cleanupOutdatedCaches: true,
        // A new version installs in the background and WAITS: it takes over on the next launch, never mid-race.
        skipWaiting: false,
        clientsClaim: true,
      },
    }),
  ],
  // Substituted into the sources; src/flags.js turns them into the exported MULTIPLAYER and ONLINE constants.
  define: {
    __MULTIPLAYER__: JSON.stringify(MULTIPLAYER),
    __ONLINE__: JSON.stringify(ONLINE),
    // shown on the title screen, so it is easy to tell which version an installed app is running
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version || '0.0.0'),
    __BUILD_ID__: JSON.stringify(new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')),
  },
  // The game renders with WebGPURenderer, so `three` resolves to the WebGPU build everywhere (it re-exports the same
  // core classes as the plain build: both import build/three.core.js). Only the car-select portraits still use the
  // classic WebGLRenderer, through `three-webgl`, which keeps that renderer in their lazily loaded chunk.
  // Node (tests) does not see these aliases: there `three` is the plain build, which shares the same core.
  resolve: {
    alias: [
      { find: /^three$/, replacement: fileURLToPath(new URL('./node_modules/three/build/three.webgpu.js', import.meta.url)) },
      { find: /^three-webgl$/, replacement: fileURLToPath(new URL('./node_modules/three/build/three.module.js', import.meta.url)) },
    ],
  },
  server: { host: true, port: 5173, strictPort: true },
  preview: { host: true, port: 5173, strictPort: true },
});
