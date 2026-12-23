// Toyz Race — main-menu tile pictures. Writes public/modes/<mode>.webp.
//   npm run mode-art            (all of them)
//   npm run mode-art -- champ   (just one; extra key=value pairs override the scene, e.g. cam=0,2,9)
// Each picture is a staged "photo" from the game itself (scripts/mode-art/scenes.js): real tracks, cars, lights and
// shadows, rendered with WebGL in a Chromium driven by Playwright, like the icons (scripts/generate-icons.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'modes');
fs.mkdirSync(outDir, { recursive: true });

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch (err) {
  console.error('This script needs Playwright:  npm i --no-save playwright && npx playwright install chromium');
  process.exit(1);
}

const MODES = ['race', 'champ', 'elim', 'battle', 'tt', 'mp', 'garage', 'boards', 'couch'];
// most pictures fill a mode tile; the Single Race tile is the big one, so its picture is larger
const SIZE = { race: [1200, 900] };
const args = process.argv.slice(2);
const only = args.filter((a) => !a.includes('='));
const extra = args.filter((a) => a.includes('=')).join('&');
const W0 = 960, H0 = 640; // twice the size of a mode tile on a large screen, saved at that size

const server = await createServer({ root, configFile: false, logLevel: 'error', optimizeDeps: { entries: ['scripts/mode-art/*.html'] }, server: { port: 5201, strictPort: false, host: '127.0.0.1' } });
await server.listen();
const base = `http://127.0.0.1:${server.config.server.port}`;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

try {
  const page = await browser.newPage({ viewport: { width: W0, height: H0 } });
  page.on('pageerror', (e) => { throw e; });
  for (const mode of only.length ? only : MODES) {
    const [W, H] = SIZE[mode] || [W0, H0];
    await page.setViewportSize({ width: W, height: H });
    await page.goto(`${base}/scripts/mode-art/shot.html?mode=${mode}&w=${W}&h=${H}${extra ? '&' + extra : ''}`);
    await page.waitForFunction('window.__ready === true', null, { timeout: 240000 });
    const png = Buffer.from((await page.evaluate(() => document.querySelector('canvas').toDataURL('image/png'))).split(',')[1], 'base64');
    const out = path.join(outDir, mode + '.webp');
    await sharp(png).webp({ quality: 72, effort: 6 }).toFile(out);
    console.log(`  modes/${mode}.webp  ${W}x${H}  ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
  }
} finally {
  await browser.close();
  await server.close();
}
