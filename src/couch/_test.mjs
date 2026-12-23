// node src/couch/_test.mjs — split-screen layout and protocol helpers
import assert from 'node:assert/strict';
import { couchLayout, fovFor } from './layout.js';
import { padUrl, parsePadHash, readInput, carTheme, cleanName, newKey } from './protocol.js';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('  ok   ' + name); };

t('layouts on 16:9 follow the doc', () => {
  const want = { 1: [1, 1, 0], 2: [2, 1, 0], 3: [2, 2, 1], 4: [2, 2, 0], 5: [3, 2, 1], 6: [3, 2, 0] };
  for (let p = 1; p <= 6; p++) {
    const L = couchLayout(p, 1920, 1080);
    assert.deepEqual([L.cols, L.rows, L.spare ? 1 : 0], want[p], 'players ' + p);
    assert.equal(L.cells.length, p);
    // same size views, covering the screen without gaps
    const area = L.cells.reduce((a, c) => a + c.w * c.h, 0) + (L.spare ? L.spare.w * L.spare.h : 0);
    assert.equal(area, 1920 * 1080);
    for (const c of L.cells) assert.ok(Math.abs(c.w - L.cells[0].w) <= 1 && Math.abs(c.h - L.cells[0].h) <= 1);
  }
  assert.deepEqual(couchLayout(2, 1920, 1080).cells, [{ x: 0, y: 0, w: 960, h: 1080 }, { x: 960, y: 0, w: 960, h: 1080 }]);
});

t('a tall screen turns 5–6 players into 2 × 3', () => {
  assert.deepEqual([couchLayout(6, 1080, 1920).cols, couchLayout(6, 1080, 1920).rows], [2, 3]);
  assert.deepEqual([couchLayout(2, 1080, 1920).cols], [2]); // 2 players: side by side, always
});

t('field of view keeps the horizontal view of 16:9', () => {
  assert.ok(Math.abs(fovFor(16 / 9) - 62) < 0.01);
  assert.ok(fovFor(8 / 9) > 62 && fovFor(8 / 9) <= 78);
  assert.ok(fovFor(32 / 9) >= 50 && fovFor(32 / 9) < 62);
});

t('pad links round trip, bad ones are refused', () => {
  const k = newKey();
  assert.match(k, /^[A-Za-z0-9]{10}$/);
  const u = padUrl('https://example.com/', 'ABCD', 2, k);
  assert.equal(u, `https://example.com/pad.html#r=ABCD&s=3&k=${k}`);
  assert.deepEqual(parsePadHash(new URL(u).hash), { code: 'ABCD', seat: 2, key: k });
  for (const h of ['', '#r=AB&s=1&k=abcdefgh', '#r=ABCD&s=9&k=abcdefgh', '#r=ABCD&s=1&k=a b', '#r=ABCD&s=0&k=abcdefgh']) assert.equal(parsePadHash(h), null, h);
});

t('controls are clamped, names cleaned', () => {
  assert.deepEqual(readInput({ s: 4, th: 3, st: -0.25, hb: 1, f: 2, sp: 'x' }), { seq: 4, throttle: 1, steer: -0.25, handbrake: true, fireN: 2, specialN: 0 });
  assert.deepEqual(readInput(null), { seq: 0, throttle: 0, steer: 0, handbrake: false, fireN: 0, specialN: 0 });
  assert.equal(cleanName('   Mia    the   Fast   Racer  '), 'Mia the Fast Rac');
});

t('car themes: readable text on light and dark cars', () => {
  assert.equal(carTheme('#ffd23f', '#e63946').ink, '#14182c'); // banana yellow: dark text
  assert.equal(carTheme('#2b2d42', '#ffd23f').ink, '#ffffff'); // midnight: white text
  assert.equal(carTheme('#ffd23f', '#e63946').accent, '#e63946');
});

console.log(`\n${n} passed`);
