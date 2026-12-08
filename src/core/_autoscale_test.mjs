// node src/core/_autoscale_test.mjs — the automatic render resolution against simulated devices.
import { AutoScale, SCALE_STEPS } from './autoscale.js';

let checks = 0, failures = 0;
const ok = (cond, msg) => { checks++; if (!cond) { failures++; console.log('  FAIL: ' + msg); } return cond; };

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/**
 * Run `seconds` of frames. `cost(scale, t)` is the time the device needs for one frame at that render scale;
 * the display shows it at the next refresh (`refresh` ms, 0 = no vsync).
 */
function run(as, seconds, cost, { refresh = 1000 / 60, jitter = 0.4, hitches = 0 } = {}) {
  let t = 0;
  const levels = new Set([as.level]);
  let changes = 0;
  while (t < seconds * 1000) {
    let ms = cost(as.scale, t) + (rnd() - 0.5) * jitter;
    if (refresh) ms = Math.max(1, Math.ceil(ms / refresh - 0.02)) * refresh + (rnd() - 0.5) * jitter;
    if (hitches && rnd() < hitches) ms += 60 + rnd() * 80;
    if (as.frame(ms, true)) { changes++; levels.add(as.level); }
    t += ms;
  }
  return { changes, levels: [...levels] };
}

console.log('# fast devices keep full resolution');
{
  const as = new AutoScale();
  const r = run(as, 300, () => 9);
  ok(as.level === 0 && r.changes === 0, `60 Hz, 9 ms frames: level ${as.level}, ${r.changes} changes`);
  const b = new AutoScale();
  const r2 = run(b, 300, () => 6, { refresh: 1000 / 120 });
  ok(b.level === 0 && r2.changes === 0, `120 Hz: level ${b.level}, ${r2.changes} changes`);
  const c = new AutoScale();
  const r3 = run(c, 300, () => 10, { hitches: 0.03 });
  ok(c.level === 0 && r3.changes === 0, `3% hitches of 60-140 ms: level ${c.level}, ${r3.changes} changes`);
  const d = new AutoScale();
  const r4 = run(d, 300, () => 16, { refresh: 0, jitter: 3 });
  ok(d.level === 0 && r4.changes === 0, `no vsync, 16 ms +-1.5: level ${d.level}`);
}

console.log('# a slow GPU gets fewer pixels until it is smooth, and stays there');
for (const refresh of [1000 / 60, 0]) {
  const as = new AutoScale();
  const gpu = (s) => 6 + 30 * s * s;      // pixels scale with the square of the render scale
  let t = 0;
  // how long until smooth?
  let smoothAt = -1;
  for (let sec = 0; sec < 60 && smoothAt < 0; sec++) {
    run(as, 1, gpu, { refresh });
    t++;
    if (gpu(as.scale) <= 1000 / 52 && smoothAt < 0) smoothAt = t;
  }
  const settled = as.level;
  ok(settled === 3, `${refresh ? 'vsync' : 'no vsync'}: settles on level ${settled} (scale ${SCALE_STEPS[settled]}), want 3`);
  ok(smoothAt > 0 && smoothAt <= 15, `smooth after ${smoothAt} s`);
  const r = run(as, 600, gpu, { refresh });
  const finalLevel = as.level;
  ok(finalLevel === settled, `10 min later still level ${finalLevel}`);
  ok(r.changes <= 10, `tries going up rarely and backs off (${r.changes} changes in 10 min)`);
}

console.log('# resolution is not the limit: undo the steps, stop trying');
{
  const capped = new AutoScale();
  const r = run(capped, 120, () => 8, { refresh: 1000 / 30 }); // battery saver: 30 fps whatever we do
  // two steps down (one may hide behind vsync), then back to full resolution
  ok(capped.level === 0 && capped.locked && r.changes === 3, `30 fps cap: level ${capped.level}, locked ${capped.locked}, ${r.changes} changes`);
  const cpu = new AutoScale();
  const r2 = run(cpu, 120, () => 26, { refresh: 0 });      // the CPU takes 26 ms, pixels do not matter
  ok(cpu.level === 0 && cpu.locked && r2.changes === 3, `CPU bound: level ${cpu.level}, ${r2.changes} changes`);
  cpu.restart();
  ok(!cpu.locked, 'restart() unlocks for the next race');
}

console.log('# the device gets faster (cooled down, other app closed): resolution comes back');
{
  const as = new AutoScale();
  let fast = false;
  run(as, 40, (s) => (fast ? 4 : 6 + 30 * s * s));
  const low = as.level;
  fast = true;
  run(as, 400, (s) => (fast ? 4 : 6 + 30 * s * s));
  ok(low >= 2 && as.level === 0, `level ${low} while slow -> ${as.level} once fast`);
}

console.log('# measuring off, disabled, restart with a remembered level');
{
  const as = new AutoScale();
  for (let i = 0; i < 2000; i++) as.frame(40, false);
  ok(as.level === 0, 'frames outside races are ignored');
  as.setEnabled(false);
  run(as, 60, () => 40);
  ok(as.level === 0 && as.scale === 1, 'disabled: full resolution');
  let seen = null;
  const b = new AutoScale({ level: 2, onChange: (l, s) => { seen = [l, s]; } });
  ok(b.level === 2 && b.scale === SCALE_STEPS[2], 'starts at a remembered level');
  b.setEnabled(false);
  ok(seen && seen[1] === 1, 'disabling reports scale 1');
  b.setEnabled(true);
  ok(seen && seen[1] === SCALE_STEPS[2], 'enabling again restores the level');
  b.restart({ level: 0 });
  ok(b.level === 0 && seen[0] === 0, 'restart({ level }) jumps to that level');
  const c = new AutoScale({ level: 99 });
  ok(c.level === SCALE_STEPS.length - 1, 'level is clamped');
}

console.log(`\n${failures ? 'FAILED' : 'ALL PASSED'} — ${checks - failures}/${checks} checks`);
process.exit(failures ? 1 : 0);
