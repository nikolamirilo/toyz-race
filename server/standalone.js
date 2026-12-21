// Toyz Race — standalone server: serves dist/ + the multiplayer relay + the online API on one port.
//   npm run build && npm run serve        (PORT=8080 npm run serve to change the port)
// With DATABASE_URL set it also answers /api (profiles, leaderboards: server/api.js, docs/DATABASE.md).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachRelay, handleMpInfo, lanAddresses } from './relay.js';
import { createApi, apiDisabled } from './api.js';

// Same opt-in switch as the client build (see src/flags.js): unset => no relay, no /mp/info.
// Build and serve must agree, so use `npm run serve:mp` with a `npm run build:mp` bundle.
export const MULTIPLAYER = /^(1|true|on|yes)$/i.test(String(process.env.VITE_MULTIPLAYER || ''));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.hdr': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
};

function statFile(p) {
  try {
    const s = fs.statSync(p);
    return s.isFile() ? s : null;
  } catch {
    return null;
  }
}

/** True for the relay path itself and anything under it ('/mp', '/mp/', '/mp/info'), not '/mpx'. */
function isRelayPath(url, relayPath) {
  const p = String(url || '').split('?')[0].replace(/\/+$/, '');
  return p === relayPath || p.startsWith(relayPath + '/');
}

/**
 * Create (not yet listening) http server serving `root` + relay + API.
 * `api`: the object from createApi() (server/api.js); without it /api answers 404.
 * @param {{ root?: string, relayPath?: string, multiplayer?: boolean, api?: { handle: (req: any, res: any) => boolean,
 *   authenticate?: (token: string) => Promise<any>, recordMatch?: (result: any) => Promise<any>,
 *   friendIds?: (playerId: string) => Promise<string[]>, ratingOf?: (playerId: string) => Promise<number>,
 *   rivalOf?: (a: string, b: string) => Promise<boolean>, recordCup?: (cup: any) => Promise<any[]> } | null,
 *   relay?: Record<string, any> | null }} [opts]  `relay`: more options for the relay (tests)
 */
export function createStandaloneServer({ root, relayPath = '/mp', multiplayer = MULTIPLAYER, api = null, relay: relayOpts = null } = {}) {
  const distDir = path.resolve(root || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'));

  const server = http.createServer((req, res) => {
    // The online API comes first: it takes POST / PATCH / DELETE, which the static rules below turn away, and an
    // unknown /api path must be a JSON 404, not index.html.
    if (api ? api.handle(req, res) : apiDisabled(req, res)) return;
    if (multiplayer && handleMpInfo(req, res, { path: relayPath })) return;
    // With multiplayer off the relay path simply does not exist: say so, rather than letting
    // the SPA fallback below hand back index.html with a 200 for /mp/info.
    if (!multiplayer && isRelayPath(req.url, relayPath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Multiplayer is disabled on this server.');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent((req.url || '/').split('?')[0]);
    } catch {
      res.writeHead(400).end('Bad request');
      return;
    }
    let file = path.join(distDir, path.normalize('/' + pathname));
    if (file !== distDir && !file.startsWith(distDir + path.sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    if (pathname.endsWith('/')) file = path.join(file, 'index.html');
    let stat = statFile(file);
    let fallback = false;
    if (!stat) {
      // SPA fallback for navigations; real 404 for missing assets (anything with an extension).
      if (path.extname(pathname)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
        return;
      }
      file = path.join(distDir, 'index.html');
      stat = statFile(file);
      fallback = true;
      if (!stat) {
        res
          .writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
          .end('dist/index.html not found - run "npm run build" first.');
        return;
      }
    }
    const ext = path.extname(file).toLowerCase();
    const isHtml = ext === '.html';
    const hashed = !fallback && /[\\/]assets[\\/]/.test(file);
    // PWA: the page, the service worker, version.json and the manifest are never stored by a browser, proxy or CDN,
    // or a new version goes unnoticed (src/pwa/register.js). The workbox runtime has the build hash in its name.
    const base = path.basename(file);
    const isServiceWorker = /^(sw(-\w+)?|service-worker|registerSW)\.js$/.test(base);
    const noStore = isHtml || isServiceWorker || base === 'version.json' || ext === '.webmanifest';
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': noStore ? 'no-store, max-age=0' : hashed || /^workbox-[\w-]+\.js$/.test(base) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    };
    if (noStore) {
      headers['CDN-Cache-Control'] = 'no-store'; // Cloudflare and other CDNs read these before Cache-Control
      headers['Surrogate-Control'] = 'no-store';
    }
    if (isServiceWorker) headers['Service-Worker-Allowed'] = '/';
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res);
  });

  // With the API the relay saves races to the match history and pays their drops (server/api.js recordMatch).
  const online = api && api.authenticate
    ? { authenticate: api.authenticate, onResult: api.recordMatch, friendsOf: api.friendIds, ratingOf: api.ratingOf, rivalOf: api.rivalOf, onCup: api.recordCup, ...(relayOpts || {}) }
    : { ...(relayOpts || {}) };
  const relay = multiplayer ? attachRelay(server, { path: relayPath, ...online }) : null;
  // Nothing else speaks websocket here: refuse other upgrade paths instead of leaving them hanging.
  // With multiplayer off that is every upgrade, including /mp.
  server.on('upgrade', (req, socket) => {
    const p = (req.url || '').split('?')[0].replace(/\/+$/, '');
    if (!multiplayer || p !== relayPath) socket.destroy();
  });
  return { server, relay, distDir };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 5173;
  // The database is optional: without DATABASE_URL the game runs as it always did. With it, the schema is brought
  // up to date before the server listens; if the database cannot be reached the game is served anyway, and the
  // API answers 503 until the database is there.
  const api = process.env.DATABASE_URL ? createApi({ databaseUrl: process.env.DATABASE_URL }) : null;
  const apiReady = api ? await api.start() : false;
  const { server, distDir } = createStandaloneServer({ api });
  // Coolify (Docker) stops the app with SIGTERM on every redeploy: close the database connections and go.
  for (const sig of /** @type {const} */ (['SIGTERM', 'SIGINT'])) {
    process.once(sig, () => {
      server.close();
      Promise.resolve(api && api.close()).catch(() => {}).then(() => process.exit(0));
      setTimeout(() => process.exit(0), 3000).unref();
    });
  }
  server.on('error', (/** @type {NodeJS.ErrnoException} */ err) => {
    console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use (set PORT=xxxx).` : err);
    process.exit(1);
  });
  server.listen(port, '0.0.0.0', () => {
    console.log(`\n  Toyz Race - serving ${distDir}`);
    if (!statFile(path.join(distDir, 'index.html'))) console.log('  (no build found: run "npm run build" first)');
    console.log(`\n  Local:   http://localhost:${port}/`);
    for (const a of lanAddresses()) console.log(`  Network: http://${a}:${port}/`);
    if (MULTIPLAYER) console.log('\n  Multiplayer relay on /mp - share a Network URL with players on your LAN.');
    else console.log('\n  Multiplayer is OFF (VITE_MULTIPLAYER not set): no relay on /mp.');
    if (!api) console.log('  Online API is OFF (DATABASE_URL not set): no profiles or leaderboards on /api.\n');
    else console.log(`  Online API on /api - database ${apiReady ? 'ready' : 'NOT reachable yet'}.\n`);
  });
}
