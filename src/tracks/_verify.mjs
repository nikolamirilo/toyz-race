// node src/tracks/_verify.mjs [trackId...] — structural checks for every track (no browser needed).
import * as THREE from 'three';
import { TRACKS, buildTrack, SURFACES } from './index.js';
import { FLIGHT, rampFlight, branchT } from './builder.js';

// the real car (src/cars) for flight checks; its owner may be mid-edit, so it is optional here
let Car = null, CARS = [];
try { ({ Car, CARS } = await import('../cars/index.js')); } catch (e) { console.log('  (cars module not importable right now: ' + e.message.split('\n')[0] + ')'); }
const DT = 1 / 120;
const carHasProfiles = !!Car && 'freeFlight' in new Car('mudmuffin'); // ramps v2 landed in src/cars/car.js
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const drawCalls = {};

let failures = 0;
const fail = (id, msg) => { failures++; console.log(`  FAIL [${id}] ${msg}`); };
const ok = (c, id, msg) => { if (!c) fail(id, msg); };
const wrapT = (d) => { d = Math.abs(d) % 1; return Math.min(d, 1 - d); };

ok(TRACKS.length === 10, 'index', 'TRACKS must have 10 entries');
const only = process.argv.slice(2);           // (optional: track ids to check, all of them by default)
for (const meta of TRACKS) {
  if (only.length && !only.includes(meta.id)) continue;
  for (const k of ['id', 'name', 'description', 'difficulty', 'defaultLaps', 'lengthLabel', 'features']) ok(meta[k] !== undefined, meta.id, 'meta.' + k);
  ok(Array.isArray(meta.features) && meta.features.length >= 2 && meta.features.length <= 4 && meta.features.every((f) => typeof f === 'string' && f.length < 22), meta.id, 'meta.features');
  const t0 = performance.now();
  const tr = buildTrack(meta.id);
  const buildMs = performance.now() - t0;
  const id = tr.id, L = tr.length;
  const K = 2000;
  const S = [];
  for (let i = 0; i < K; i++) S.push(tr.sample(i / K));
  const maxHW = Math.max(...S.map((s) => s.halfWidth)), minHW = Math.min(...S.map((s) => s.halfWidth));

  // --- API shape
  for (const k of ['group', 'background', 'length', 'sample', 'project', 'startGrid', 'pickupSpots', 'obstacles', 'boostPads', 'minimap', 'update', 'dispose', 'sun', 'ramps', 'rampContact', 'kickables', 'hoops', 'hoopHit', 'surfaces', 'surfaceAt', 'hazards', 'setHazardTime', 'setHazardsEnabled'])
    ok(tr[k] !== undefined && tr[k] !== null, id, 'missing ' + k);
  ok(tr.group.isGroup, id, 'group');
  ok(tr.background.isColor || tr.background.isTexture, id, 'background type');
  ok(tr.fog === null || tr.fog.isFog, id, 'fog type');

  // --- closed + length
  const gap = S[0].pos.distanceTo(tr.sample(0.99999).pos);
  ok(gap < 0.05, id, 'curve not closed: ' + gap);
  ok(Math.abs(tr.sample(1).pos.distanceTo(S[0].pos)) < 1e-6, id, 'sample(1) != sample(0)');
  ok(L >= 450 && L <= 900, id, 'length ' + L.toFixed(1));
  let acc = 0;
  for (let i = 0; i < K; i++) { const a = S[i].pos, b = S[(i + 1) % K].pos; acc += Math.hypot(a.x - b.x, a.z - b.z); }
  ok(Math.abs(acc - L) < L * 0.005, id, `length mismatch ${acc.toFixed(1)} vs ${L.toFixed(1)}`);

  // --- vectors, slopes, curvature
  let maxSlope = 0, minR = Infinity, maxY = -Infinity, minY = Infinity;
  for (let i = 0; i < K; i++) {
    const s = S[i], n = S[(i + 1) % K], p = S[(i + K - 1) % K];
    ok(Math.abs(s.tangent.length() - 1) < 1e-6 && Math.abs(s.right.length() - 1) < 1e-6 && Math.abs(s.right.y) < 1e-9, id, 'non-unit vectors at ' + i);
    ok(Math.abs(s.right.x * s.tangent.x + s.right.z * s.tangent.z) < 1e-3, id, 'right not perpendicular at ' + i);
    // right = (-tz, 0, tx) convention: heading increases to the LEFT, right is -X when facing +Z
    const hl = Math.hypot(s.tangent.x, s.tangent.z);
    ok(Math.abs(s.right.x + s.tangent.z / hl) < 1e-3 && Math.abs(s.right.z - s.tangent.x / hl) < 1e-3, id, 'right handedness at ' + i);
    const dx = n.pos.x - s.pos.x, dz = n.pos.z - s.pos.z;
    ok(dx * s.tangent.x + dz * s.tangent.z > 0, id, 'tangent not along increasing t at ' + i);
    maxSlope = Math.max(maxSlope, Math.abs(Math.atan2(n.pos.y - s.pos.y, Math.hypot(dx, dz))));
    let dh = Math.atan2(n.tangent.x, n.tangent.z) - Math.atan2(p.tangent.x, p.tangent.z);
    while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    const ds = Math.hypot(n.pos.x - p.pos.x, n.pos.z - p.pos.z);
    if (Math.abs(dh) > 1e-6) minR = Math.min(minR, ds / Math.abs(dh));
    maxY = Math.max(maxY, s.pos.y); minY = Math.min(minY, s.pos.y);
    ok(s.halfWidth >= 6 && s.halfWidth <= 12.001, id, 'halfWidth out of range: ' + s.halfWidth);
  }
  const slopeDeg = (maxSlope * 180) / Math.PI;
  ok(slopeDeg < 25, id, 'slope ' + slopeDeg.toFixed(1));
  ok(minR > maxHW + tr.wallOffset + 1, id, `min corner radius ${minR.toFixed(1)} too tight for halfWidth ${maxHW}`);
  ok(minY > 0.05, id, 'road below ground ' + minY);

  // --- no self intersection / overlap: non-adjacent parts must be > 2*hw + 2 (+ walls) apart
  let minSep = Infinity;
  const guard = Math.ceil(((Math.PI * (2 * maxHW + 6)) / L) * K) + 4; // skip neighbours within a half-circle of arc
  for (let i = 0; i < K; i++) for (let j = i + guard; j < K; j++) {
    if (K - j + i < guard) continue;
    const d = Math.hypot(S[i].pos.x - S[j].pos.x, S[i].pos.z - S[j].pos.z) - S[i].halfWidth - S[j].halfWidth;
    if (d < minSep) minSep = d;
  }
  ok(minSep > 2 + 2 * tr.wallOffset, id, `road overlaps itself: free gap ${minSep.toFixed(2)}`);
  const segX = (a, b, c, d) => {
    const o = (p, q, r) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
    return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
  };
  let crossings = 0;
  const KS = 500;
  for (let i = 0; i < KS; i++) for (let j = i + 2; j < KS; j++) {
    if (i === 0 && j === KS - 1) continue;
    if (segX(S[i * 4].pos, S[((i + 1) * 4) % K].pos, S[j * 4].pos, S[((j + 1) * 4) % K].pos)) crossings++;
  }
  ok(crossings === 0, id, 'centerline self-intersections: ' + crossings);

  // --- project round trip (global + hinted), lateral offsets, no branch jumping with a hint
  let maxDt = 0, maxLat = 0, maxLatErr = 0, maxDy = 0;
  const v = new THREE.Vector3();
  for (let k = 0; k < 200; k++) {
    const t = (k + 0.37) / 200;
    const s = tr.sample(t);
    for (const hint of [undefined, t, t - 4 / L, t + 4 / L]) {
      const p = tr.project(s.pos, hint);
      maxDt = Math.max(maxDt, wrapT(p.t - t) * L);
      maxLat = Math.max(maxLat, Math.abs(p.lateral));
      maxDy = Math.max(maxDy, Math.abs(p.y - s.pos.y));
      ok(Math.abs(p.halfWidth - s.halfWidth) < 0.05, id, 'project halfWidth');
    }
    for (const f of [-0.9, -0.5, 0.5, 0.9]) {
      const lat = f * s.halfWidth;
      v.copy(s.pos).addScaledVector(s.right, lat);
      for (const hint of [undefined, t]) {
        const p = tr.project(v, hint);
        // (beside a fork the point can lie deeper inside the branch road: then it is that road's)
        if (p.branch >= 0) { ok(Math.abs(p.lateral) <= p.halfWidth + 1e-6, id, `offset point at t=${t.toFixed(3)} lat=${lat.toFixed(1)} handed to a branch it is not on`); continue; }
        maxLatErr = Math.max(maxLatErr, Math.abs(p.lateral - lat));
        ok(wrapT(p.t - t) * L < 1.0, id, `offset projection moved t by ${(wrapT(p.t - t) * L).toFixed(2)} at t=${t.toFixed(3)} lat=${lat.toFixed(1)}`);
      }
    }
  }
  ok(maxDt < 0.02, id, 'round trip t error (units) ' + maxDt);
  ok(maxLat < 0.01, id, 'round trip lateral ' + maxLat);
  ok(maxDy < 0.01, id, 'round trip y ' + maxDy);
  ok(maxLatErr < 0.12, id, 'lateral offset error ' + maxLatErr);
  // simulated lap with hint, including wrap, driving on the wall line
  let hint = 0.98, bad = 0;
  for (let k = 0; k < 3000; k++) {
    const t = (0.98 + (k / 3000) * 1.1) % 1;
    const s = tr.sample(t);
    v.copy(s.pos).addScaledVector(s.right, (k % 2 ? 1 : -1) * s.halfWidth);
    const p = tr.project(v, hint);
    if (p.branch >= 0) { if (Math.abs(p.lateral) > p.halfWidth + 1e-6) bad++; continue; } // the wall line crosses a fork opening
    if (wrapT(p.t - t) * L > 1.5) bad++;
    hint = p.t;
  }
  ok(bad === 0, id, 'hinted lap lost track ' + bad + ' times');
  // stale hint far away must still find the right place (teleport / respawn)
  { const s = tr.sample(0.5); const p = tr.project(s.pos, 0.02); ok(wrapT(p.t - 0.5) * L < 0.5, id, 'stale hint not recovered'); }

  // --- branches: alternate routes that leave the main road and rejoin it further on
  const BR = tr.branches || [];
  ok(Array.isArray(BR) && BR.length >= 1 && BR.length <= 3, id, 'every track has 1-3 branches, not ' + BR.length);
  ok(Array.isArray(tr.minimap.branches) && tr.minimap.branches.length === BR.length, id, 'minimap.branches');
  let forkSigns = 0;
  tr.group.traverse((o) => { if (o.name === 'forksign') forkSigns++; });
  ok(forkSigns === BR.filter((b) => tr.debug.branches[b.index].def.sign !== false).length, id, 'one fork sign per branch');
  const brStats = [];
  BR.forEach((B, bi) => {
    const bt = `branch '${B.name}'`, Ln = tr.debug.branches[bi];
    ok(B.index === bi && typeof B.name === 'string' && B.name.length > 0 && B.name.length < 22, id, bt + ': meta');
    ok(B.t0 > 0.03 && B.t1 < 0.97 && B.t1 > B.t0 && B.t0 * L > 50 && (1 - B.t1) * L > 50, id, bt + ': too close to the start / finish');
    if (bi > 0) ok(B.t0 - BR[bi - 1].t1 > 30 / L, id, bt + ': starts before the previous branch has rejoined');
    ok(B.halfWidth >= 6 && B.halfWidth <= 12.001 && B.halfWidth <= maxHW + 1e-6, id, bt + ': halfWidth ' + B.halfWidth);
    const ratio = B.length / B.span;
    ok(ratio > 0.65 && ratio < 1.4, id, `${bt}: length ${B.length.toFixed(0)} vs ${B.span.toFixed(0)} of main road it replaces`);
    ok(Math.abs(Ln.L - B.length) < 1e-6 && Ln.closed === false, id, bt + ': line');
    // sampled along its length: continuous, unit frame, a radius the cars can take
    // (evenly along its length: t is not linear in distance on a branch)
    const KB = 400, BS = [], BT = [];
    for (let k = 0; k <= KB; k++) { BT.push(branchT(Ln, (k / KB) * (Ln.N - 1))); BS.push(tr.sample(BT[k], undefined, bi)); }
    for (let k = 1; k <= KB; k++) ok(BT[k] > BT[k - 1], id, bt + ': t does not increase along it');
    let bMinR = Infinity, maxStep = 0, bMaxSlope = 0;
    for (let k = 0; k <= KB; k++) {
      const q = BS[k];
      ok(Math.abs(q.tangent.length() - 1) < 1e-6 && Math.abs(q.right.length() - 1) < 1e-6 && Math.abs(q.right.y) < 1e-9, id, bt + ': non-unit vectors');
      ok(q.branch === bi, id, bt + ': sample(t, out, branch) does not follow it');
      if (k > 0) {
        const a = BS[k - 1];
        const ds = Math.hypot(q.pos.x - a.pos.x, q.pos.z - a.pos.z);
        maxStep = Math.max(maxStep, ds);
        bMaxSlope = Math.max(bMaxSlope, Math.atan2(Math.abs(q.pos.y - a.pos.y), ds));
        let dh = Math.atan2(q.tangent.x, q.tangent.z) - Math.atan2(a.tangent.x, a.tangent.z);
        while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
        if (k > 1 && k < KB && Math.abs(dh) > 1e-6) bMinR = Math.min(bMinR, ds / Math.abs(dh));
      }
    }
    ok(maxStep < (B.length / KB) * 1.5, id, bt + ': jumps along its length');
    ok(bMinR > B.halfWidth + tr.wallOffset + 1, id, `${bt}: corner radius ${bMinR.toFixed(1)} too tight`);
    ok((bMaxSlope * 180) / Math.PI < 25, id, bt + ': too steep');
    // its ends sit on the main road, heading the same way
    for (const [k, t] of [[0, B.t0], [KB, B.t1]]) {
      const m = tr.sample(t);
      ok(m.pos.distanceTo(BS[k].pos) < 1e-6 && m.tangent.angleTo(BS[k].tangent) < 1e-3, id, bt + ': does not meet the main road at its end');
    }
    // where it is clear of the main road the point belongs to it: project round trip (hinted and global)
    let clearN = 0;
    for (let k = 0; k <= KB; k++) {
      const sArc = (k / KB) * B.length;
      if (sArc < Ln.sA + 2 || sArc > Ln.sB - 2) continue;
      clearN++;
      const t = BT[k];
      for (const hint of [t, undefined]) {
        const p = tr.project(BS[k].pos, hint);
        ok(p.branch === bi && Math.abs(p.lateral) < 0.05 && Math.abs(p.t - t) * L < 0.6 && Math.abs(p.y - BS[k].pos.y) < 0.02 && Math.abs(p.halfWidth - B.halfWidth) < 1e-6, id,
          `${bt}: round trip at ${sArc.toFixed(1)} (${hint === undefined ? 'global' : 'hinted'}) -> branch ${p.branch} t ${p.t.toFixed(4)} vs ${t.toFixed(4)} lat ${p.lateral.toFixed(2)}`);
        for (const f of [-0.9, 0.9]) {
          const lat = f * B.halfWidth;
          v.copy(BS[k].pos).addScaledVector(BS[k].right, lat);
          const q = tr.project(v, hint);
          ok(q.branch === bi && Math.abs(q.lateral - lat) < 0.15, id, `${bt}: offset point at ${sArc.toFixed(1)} lat ${lat.toFixed(1)} -> branch ${q.branch} lat ${q.lateral.toFixed(2)}`);
        }
      }
      // ... and far enough from every other piece of road (the bypassed main road, other branches)
      let gapMain = Infinity;
      for (let i = 0; i < K; i += 2) gapMain = Math.min(gapMain, Math.hypot(S[i].pos.x - BS[k].pos.x, S[i].pos.z - BS[k].pos.z) - S[i].halfWidth - B.halfWidth);
      ok(gapMain > 2 * tr.wallOffset - 0.05, id, `${bt}: ${gapMain.toFixed(2)} from the main road at ${sArc.toFixed(1)}`);
      if (sArc > Ln.sA + 25 && sArc < Ln.sB - 25) ok(gapMain > 2 + 2 * tr.wallOffset, id, `${bt}: squeezes the main road (gap ${gapMain.toFixed(2)} at ${sArc.toFixed(1)})`);
      for (const O of BR) {
        if (O === B) continue;
        for (let j = 0; j <= 200; j++) {
          const o = tr.sample(O.t0 + ((O.t1 - O.t0) * j) / 200, undefined, O.index);
          ok(Math.hypot(o.pos.x - BS[k].pos.x, o.pos.z - BS[k].pos.z) - O.halfWidth - B.halfWidth > 2 + 2 * tr.wallOffset, id, `${bt}: overlaps branch '${O.name}'`);
        }
      }
    }
    ok(clearN > KB * 0.3, id, `${bt}: clear of the main road along only ${((100 * clearN) / KB).toFixed(0)}% of it`);
    // the main road stays the main road through the fork and the merge
    for (let t = B.t0 - 0.03; t <= B.t1 + 0.03; t += 1 / L) {
      const m = tr.sample(t), p = tr.project(m.pos, t);
      ok(p.branch === -1 && wrapT(p.t - t) * L < 0.05, id, `${bt}: main centre line at t=${t.toFixed(3)} handed to branch ${p.branch}`);
    }
    // drive it: main road -> fork -> branch -> merge -> main road, on three lines, with the hint a car keeps
    let maxBack = 0, maxJump = 0, lost = 0, endOn = 0;
    for (const f of [-0.75, 0, 0.75]) {
      const pts = [];
      // (one continuous line: the same offset from the centre of whichever road it is on)
      for (let d = -30; d < 0; d += 0.5) { const m = tr.sample(B.t0 + d / L); pts.push(m.pos.clone().addScaledVector(m.right, f * B.halfWidth)); }
      for (let k = 0; k <= KB; k++) pts.push(BS[k].pos.clone().addScaledVector(BS[k].right, f * B.halfWidth));
      for (let d = 0.5; d <= 30; d += 0.5) { const m = tr.sample(B.t1 + d / L); pts.push(m.pos.clone().addScaledVector(m.right, f * B.halfWidth)); }
      let hint = B.t0 - 30 / L, prevT = hint;
      for (const q of pts) {
        const p = tr.project(q, hint);
        if (Math.abs(p.lateral) > p.halfWidth + 1e-6) lost++;
        const dt = wrapT(p.t - prevT) * L * (p.t >= prevT ? 1 : -1);
        maxBack = Math.max(maxBack, -dt); maxJump = Math.max(maxJump, dt);
        prevT = p.t; hint = p.t;
      }
      const last = tr.project(pts[pts.length - 1], hint);
      if (last.branch === -1 && Math.abs(last.t - (B.t1 + 30 / L)) * L < 0.6) endOn++;
    }
    ok(lost === 0, id, `${bt}: a car driving through it leaves the road ${lost} times`);
    // (where two roads part at an angle a car's t on one is not quite its t on the other: the switch may skip a
    // few units, well inside the step race-core takes at once - 1% of the lap)
    ok(maxBack < 0.009 * L && maxJump < 0.009 * L, id, `${bt}: progress through it is not smooth (back ${maxBack.toFixed(2)}, jump ${maxJump.toFixed(2)})`);
    ok(endOn === 3, id, bt + ': a car driving through it does not come back to the main road');
    brStats.push(`${B.name} ${B.length.toFixed(0)}/${B.span.toFixed(0)}u hw ${B.halfWidth} R${bMinR.toFixed(0)}`);
  });
  const pr0 = performance.now();
  for (let k = 0; k < 20000; k++) tr.project(S[(k * 7) % K].pos, ((k * 7) % K) / K);
  const hintedUs = ((performance.now() - pr0) / 20000) * 1000;
  const pr1 = performance.now();
  for (let k = 0; k < 20000; k++) tr.project(S[(k * 7) % K].pos);
  const globalUs = ((performance.now() - pr1) / 20000) * 1000;

  // --- start grid
  ok(tr.startGrid.length === 12, id, 'startGrid length');
  const h0 = Math.atan2(S[0].tangent.x, S[0].tangent.z);
  tr.startGrid.forEach((g, i) => {
    const p = tr.project(g.pos);
    ok(Math.abs(p.lateral) < p.halfWidth - 1.2, id, `grid ${i} off road (lat ${p.lateral.toFixed(1)})`);
    ok(p.t > 0.9, id, `grid ${i} not behind the line (t=${p.t.toFixed(3)})`);
    ok((1 - p.t) * L > 3 && (1 - p.t) * L < 40, id, `grid ${i} distance behind line ${((1 - p.t) * L).toFixed(1)}`);
    ok(Math.abs(g.pos.y - p.y) < 0.02, id, `grid ${i} y`);
    let dh = g.heading - h0; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    ok(Math.abs(dh) < 0.12, id, `grid ${i} heading differs from start heading by ${dh.toFixed(2)}`);
    for (let j = 0; j < i; j++) ok(g.pos.distanceTo(tr.startGrid[j].pos) > 3, id, `grid ${i}/${j} too close`);
    if (i > 0) ok(p.t < tr.project(tr.startGrid[i - 1].pos).t, id, `grid ${i} should be behind grid ${i - 1}`);
  });
  // start straight: low curvature 45 units behind and 30 ahead of the line
  for (let d = -45; d <= 30; d += 3) {
    const a = tr.sample(d / L), b = tr.sample((d + 3) / L);
    let dh = Math.atan2(b.tangent.x, b.tangent.z) - Math.atan2(a.tangent.x, a.tangent.z);
    while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    ok(Math.abs(dh) < 0.03, id, 'start straight is curved at ' + d);
  }

  // --- pickups, boost pads, obstacles
  ok(tr.pickupSpots.length >= 12 && tr.pickupSpots.length <= 33, id, 'pickup count ' + tr.pickupSpots.length);
  for (const s of tr.pickupSpots) {
    const p = tr.project(s);
    ok(Math.abs(p.lateral) < p.halfWidth - 1.5, id, 'pickup off road');
    if (s.air) {
      // air crate: only a jumping car gets it (the race collects these by 3D distance)
      ok(s.y - p.y > 3 && s.y - p.y < 9, id, 'air crate height ' + (s.y - p.y).toFixed(2));
      for (const g of tr.startGrid) ok(g.pos.distanceTo(s) > 3.4, id, 'air crate within reach of the grid');
      continue;
    }
    ok(Math.abs(s.y - p.y) < 0.02, id, 'pickup y');
    for (const g of tr.startGrid) ok(g.pos.distanceTo(s) > 8, id, 'pickup on grid');
  }
  ok(tr.pickupSpots.filter((s) => !s.air).length >= 12, id, 'ground pickups');
  ok(tr.boostPads.length >= 2 && tr.boostPads.length <= 14, id, 'boost pad count');
  for (const b of tr.boostPads) {
    const p = tr.project(b);
    ok(Math.abs(p.lateral) + b.radius < p.halfWidth, id, 'boost pad off road');
    ok((b.branch ?? -1) === p.branch, id, 'boost pad on the wrong road');
    const s = tr.sample(p.t, undefined, p.branch);
    let dh = b.heading - Math.atan2(s.tangent.x, s.tangent.z); while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    ok(Math.abs(dh) < 0.05, id, 'boost heading');
  }
  ok(tr.obstacles.length <= 6, id, 'too many obstacles');
  for (const o of tr.obstacles) {
    const p = tr.project(o);
    ok(Math.abs(p.lateral) + o.radius < p.halfWidth, id, 'obstacle not inside road');
    ok(p.halfWidth * 2 - o.radius * 2 - (p.halfWidth - Math.abs(p.lateral) - o.radius) > 6, id, 'obstacle leaves no gap');
    ok(p.t * L > 40 && (1 - p.t) * L > 45, id, 'obstacle too close to the start');
    for (const s of tr.pickupSpots) ok(Math.hypot(s.x - o.x, s.z - o.z) > 8, id, 'obstacle on a pickup');
    for (const b of tr.boostPads) ok(Math.hypot(b.x - o.x, b.z - o.z) > 12, id, 'obstacle on a boost pad');
  }
  ok(tr.minimap.length >= 100 && tr.minimap.length <= 140 && tr.minimap[0].length === 2, id, 'minimap');

  // --- jump ramps: on the road, on a straight, clear of the grid / pickups / static obstacles, a speed strip in front
  ok(Array.isArray(tr.ramps) && tr.ramps.length >= 2 && tr.ramps.length <= 4, id, 'ramp count');
  ok(tr.ramps.some((r) => r.type === 'kicker') && tr.ramps.some((r) => r.type === 'mega' || r.type === 'table'), id, 'needs a kicker and a mega / table ramp');
  const rampPt = (r, u, v) => new THREE.Vector3(r.x + r.fx * u + r.lx * v, 0, r.z + r.fz * u + r.lz * v);
  const profAt = (r, u) => { const P = r.profile; let k = 1; while (k < P.length - 1 && u > P[k][0]) k++; return P[k - 1][1] + ((P[k][1] - P[k - 1][1]) * (u - P[k - 1][0])) / (P[k][0] - P[k - 1][0]); };
  const flightNotes = [];
  for (const r of tr.ramps || []) {
    const tag = `${r.type} ramp @${(r.t * L).toFixed(0)}`;
    for (const [u, v] of [[0, -r.hw], [0, r.hw], [r.len, -r.hw], [r.len, r.hw]]) {
      const p = tr.project(rampPt(r, u, v));
      ok(Math.abs(p.lateral) < p.halfWidth - 0.2, id, `ramp corner off road (lat ${p.lateral.toFixed(2)})`);
    }
    const free = Math.max(...[-1, 1].map((sd) => { const p = tr.project(rampPt(r, r.len / 2, sd * r.hw)); return p.halfWidth - Math.abs(p.lateral); }));
    ok(free > 3, id, 'ramp leaves no lane to drive around it: ' + free.toFixed(2));
    ok(Math.atan(r.h / r.len) < (22 * Math.PI) / 180, id, 'ramp too steep');
    // -- v2 fields + height profile
    ok(['kicker', 'mega', 'table'].includes(r.type) && typeof r.shortcut === 'boolean' && typeof r.yaw === 'number', id, tag + ': type / shortcut / yaw');
    const P = r.profile;
    ok(Array.isArray(P) && P.length >= 2 && P[0][0] === 0 && P[0][1] === 0 && Math.abs(P[P.length - 1][0] - r.len) < 1e-9, id, tag + ': profile ends');
    let maxSeg = 0, maxH = 0;
    for (let k = 1; k < P.length; k++) {
      ok(P[k][0] > P[k - 1][0] && P[k][1] >= 0, id, tag + ': profile not increasing in u');
      maxSeg = Math.max(maxSeg, Math.abs((P[k][1] - P[k - 1][1]) / (P[k][0] - P[k - 1][0]))); maxH = Math.max(maxH, P[k][1]);
    }
    ok(maxSeg < 0.42, id, tag + ': profile slope ' + maxSeg.toFixed(2));
    ok(Math.abs(maxH - r.h) < 1e-9 && Math.abs(r.hEnd - P[P.length - 1][1]) < 1e-9, id, tag + ': h / hEnd');
    ok(Math.abs(r.exitSlope - (P[P.length - 1][1] - P[P.length - 2][1]) / (P[P.length - 1][0] - P[P.length - 2][0])) < 1e-9, id, tag + ': exitSlope');
    if (r.type === 'kicker') ok(P.length === 2 && r.hEnd === r.h && Math.abs(r.exitSlope - r.h / r.len) < 1e-12, id, tag + ': a kicker is a plain wedge');
    if (r.type === 'mega') ok(r.hEnd === r.h && r.exitSlope > (1.3 * r.h) / r.len && r.len >= 11 && r.h >= 2.2, id, tag + ': mega must curve up to its lip');
    if (r.type === 'table') ok(r.hEnd === 0 && P.some((q, k) => k > 0 && q[1] === r.h && P[k - 1][1] === r.h), id, tag + ': table needs a flat top and a down-slope');
    // rampContact follows the profile: exact at every u, continuous, slope = dh/du, clamped in the pad zone
    let prevH = 0, contactErr = 0, jump = 0, slopeErr = 0;
    const co = {};
    for (let k = 0; k <= 200; k++) {
      const u = 1e-4 + (k / 200) * (r.len - 2e-4), q = rampPt(r, u, (k % 5 - 2) * 0.4 * r.hw);   // just inside the footprint
      const c = tr.rampContact(q.x, q.z, 0, co);
      if (!c || !c.inside || c.ramp !== r) { fail(id, tag + ': rampContact misses the ramp at u=' + u.toFixed(2)); break; }
      contactErr = Math.max(contactErr, Math.abs(c.h - profAt(r, u)));
      if (r.type === 'kicker') contactErr = Math.max(contactErr, Math.abs(c.h - (r.h * u) / r.len));
      if (k > 0) { jump = Math.max(jump, Math.abs(c.h - prevH)); if (k < 200) slopeErr = Math.max(slopeErr, Math.abs(c.slope - (profAt(r, u + 1e-4) - profAt(r, u - 1e-4)) / 2e-4) > 1e-6 && !P.some((n) => Math.abs(n[0] - u) < 2e-4) ? 1 : 0); }
      prevH = c.h;
    }
    ok(contactErr < 1e-6, id, tag + ': rampContact height differs from the profile by ' + contactErr);
    ok(jump <= (maxSeg * r.len) / 200 + 1e-9, id, tag + ': rampContact height jumps ' + jump.toFixed(3));
    ok(slopeErr === 0, id, tag + ': rampContact slope');
    { const a = rampPt(r, r.len + 0.3, 0), c = tr.rampContact(a.x, a.z, 0.5, co); ok(c && !c.inside && Math.abs(c.h - r.hEnd) < 1e-9, id, tag + ': pad zone beyond the far end'); }
    // -- room: the road stays straight (within 12 degrees) for the whole boosted flight, and roughly level
    const pr = tr.project(new THREE.Vector3(r.x, 0, r.z));
    const t0 = pr.t;
    ok(r.flight > r.len && r.flight < 110, id, tag + ': flight estimate');
    const roadH = Math.atan2(tr.sample(t0).tangent.x, tr.sample(t0).tangent.z);
    // (kickers and megas also keep the old 50-unit rule; a table sets a car down on its own slope)
    const roomEnd = r.type === 'table' ? r.flight + 4 : Math.max(50, r.flight + 4);
    for (let d = -4; d <= roomEnd; d += 2) {
      const a = tr.sample(t0 + d / L);
      const dh = angDiff(Math.atan2(a.tangent.x, a.tangent.z), roadH);
      ok(Math.abs(dh) < (d <= r.flight + 4 ? 0.215 : 0.32), id, `road bends ${dh.toFixed(2)} rad ${d} units from a ${r.type} ramp (flight ${r.flight.toFixed(0)})`);
      ok(Math.abs(a.pos.y - pr.y) < 2.5, id, `road height changes too much ${d} units from a ramp`);
    }
    if (!r.shortcut) ok(Math.abs(r.yaw) < 0.2, id, tag + ': yaw');
    for (const g of tr.startGrid) ok(g.pos.distanceTo(new THREE.Vector3(r.x, g.pos.y, r.z)) > r.len + 6, id, 'ramp on the start grid');
    for (const sp of tr.pickupSpots) if (!sp.air) ok(!tr.rampContact(sp.x, sp.z, 2.5), id, 'pickup on a ramp');
    for (const o of tr.obstacles) {
      const po = tr.project(new THREE.Vector3(o.x, 0, o.z));
      const dd = wrapT(po.t - t0) * L * Math.sign(((po.t - t0 + 1.5) % 1) - 0.5);
      // (a table needs no run-up: an obstacle in another lane may stand closer behind it)
      const runUp = r.type === 'table' && Math.abs(po.lateral - r.lat) > r.hw + (o.radius || 1.5) + 2.5 ? 8 : 20;
      ok(!(dd > -runUp && dd < roomEnd), id, 'static obstacle in a ramp run-up / landing');
    }
    // the speed strip in its lane, 10-20 units before the low edge (a table may do without one)
    const strip = tr.boostPads.some((b) => {
      const u = (b.x - r.x) * r.fx + (b.z - r.z) * r.fz, v = (b.x - r.x) * r.lx + (b.z - r.z) * r.lz;
      return u < -10 && u > -20 && Math.abs(v) < 0.5;
    });
    ok(strip === r.pad, id, r.pad ? 'no speed strip in front of a ramp' : 'unexpected speed strip');
    ok(r.pad || r.type === 'table', id, tag + ': only a table may come without its speed strip');
    // contact helper
    const c = tr.rampContact(rampPt(r, r.len / 2, 0).x, rampPt(r, r.len / 2, 0).z, 0);
    ok(c && c.inside && Math.abs(c.h - profAt(r, r.len / 2)) < 1e-6, id, 'rampContact mid ramp');
    ok(!tr.rampContact(rampPt(r, -1, 0).x, rampPt(r, -1, 0).z, 0.5), id, 'rampContact in front of a ramp');
    ok(tr.rampContact(rampPt(r, -0.3, 0).x, rampPt(r, -0.3, 0).z, 0.5)?.inside === false, id, 'rampContact pad');

    // -- flights: ballistic estimate, and the real car when src/cars is importable
    const fb = rampFlight(r, FLIGHT.vBoost), fp = rampFlight(r, FLIGHT.vPlain);
    if (r.type === 'mega') ok(fb.time > 1.15 && fb.time < 1.45 && fb.apexH > 6 && fb.apexH < 7.3, id, `${tag}: boosted flight ${fb.time.toFixed(2)} s, ${fb.apexH.toFixed(1)} high (want 1.2-1.4 s, 6-7)`);
    if (r.type === 'table') ok(fb.apexH - r.h < 1.6 && fb.dist < 34, id, `${tag}: a table must stay tame (hop ${(fb.apexH - r.h).toFixed(2)}, ${fb.dist.toFixed(0)}u)`);
    const yLip = tr.project(rampPt(r, r.len, 0)).y;
    const arcY = (f, v, u) => { const tt = (u - f.u0) / v; return yLip + f.h0 + f.vy * tt - 0.5 * FLIGHT.gravity * tt * tt + 0.5; }; // car centre
    const hoop = tr.hoops.find((h) => tr.ramps[h.ramp] === r);
    const crate = tr.pickupSpots.find((sp) => sp.air && Math.abs((sp.x - r.x) * r.lx + (sp.z - r.z) * r.lz) < 0.01 && (sp.x - r.x) * r.fx + (sp.z - r.z) * r.fz > r.len && (sp.x - r.x) * r.fx + (sp.z - r.z) * r.fz < r.flight);
    ok(!!hoop === (r.hEnd > 0.3) && !!crate === (r.hEnd > 0.3), id, tag + ': every lip gets a hoop and an air crate (tables none)');
    let note = `${r.type}@${(r.t * L).toFixed(0)}: est plain ${fp.dist.toFixed(0)}u/${fp.time.toFixed(2)}s boosted ${fb.dist.toFixed(0)}u/${fb.time.toFixed(2)}s peak ${fb.apexH.toFixed(1)}`;
    if (hoop && crate) {
      const hu = (hoop.x - r.x) * r.fx + (hoop.z - r.z) * r.fz, cu = (crate.x - r.x) * r.fx + (crate.z - r.z) * r.fz;
      ok(Math.abs((hoop.x - r.x) * r.lx + (hoop.z - r.z) * r.lz) < 0.01 && Math.abs(angDiff(hoop.heading, r.heading)) < 1e-9, id, tag + ': hoop not on the flight line');
      ok(Math.abs(hu - fb.apexU) < 0.05 && Math.abs(hoop.y - arcY(fb, FLIGHT.vBoost, hu)) < 0.05, id, tag + ': hoop is not at the apex of the boosted arc');
      ok(Math.abs(arcY(fp, FLIGHT.vPlain, hu) - hoop.y) > hoop.radius, id, tag + ': the plain arc also threads the hoop');
      ok(Math.abs(cu - fp.apexU) < 0.05 && Math.abs(crate.y - arcY(fp, FLIGHT.vPlain, cu)) < 0.05, id, tag + ': air crate is not at the apex of the plain arc');
      ok(hoop.radius >= 2 && hoop.radius <= 3 && hoop.y - hoop.radius - tr.project(new THREE.Vector3(hoop.x, 0, hoop.z)).y > 1.6, id, tag + ': hoop radius / clearance over the road');
      ok(wrapT(hoop.t - tr.project(new THREE.Vector3(hoop.x, 0, hoop.z)).t) < 1e-6, id, tag + ': hoop.t');
    }
    if (Car) {
      // full-throttle run in the ramp's lane from 60 units back; `plain` takes the speed strips away
      const run = (carId, plain) => {
        const pads = plain ? tr.boostPads.splice(0) : null;
        const car = new Car(carId);
        const s = tr.sample(t0 - 60 / L);
        car.placeAt(new THREE.Vector3(s.pos.x + s.right.x * pr.lateral, 0, s.pos.z + s.right.z * pr.lateral), Math.atan2(s.tangent.x, s.tangent.z), tr);
        const out = { launch: 0, air: 0, dist: 0, peak: 0, hoop: 99, crate: 99, landLat: 0, landHW: 0, off: false };
        let from = null, wasUp = false, px = car.pos.x, py = car.pos.y, pz = car.pos.z;
        for (let i = 0; i < 7 / DT; i++) {
          const sp = tr.sample(car.trackT + 12 / L);
          const e = angDiff(Math.atan2(sp.pos.x + sp.right.x * pr.lateral - car.pos.x, sp.pos.z + sp.right.z * pr.lateral - car.pos.z), car.heading);
          car.controls.throttle = 1; car.controls.steer = Math.max(-1, Math.min(1, e * 3));
          car.update(DT, tr);
          const u = (car.pos.x - r.x) * r.fx + (car.pos.z - r.z) * r.fz;
          if (!from && !car.onGround && u > (r.hEnd > 0.3 ? r.len - 1 : r.crestU - 1) && u < r.len + 6) { from = car.pos.clone(); out.launch = Math.hypot(car.vel.x, car.vel.z); }
          if (from && !wasUp) {
            if (car.onGround) { wasUp = true; out.dist = Math.hypot(car.pos.x - from.x, car.pos.z - from.z); out.landLat = car.lateral; out.landHW = tr.sample(car.trackT).halfWidth; out.off = !!car.offTrack; break; }
            out.air += DT; out.peak = Math.max(out.peak, car.pos.y - tr.project(car.pos, car.trackT).y);
            if (hoop) { // crossing of the ring plane
              const a = (px - hoop.x) * r.fx + (pz - hoop.z) * r.fz, b = (car.pos.x - hoop.x) * r.fx + (car.pos.z - hoop.z) * r.fz;
              if (a < 0 && b >= 0) { const k = a / (a - b); out.hoop = Math.hypot(px + (car.pos.x - px) * k - hoop.x, py + (car.pos.y - py) * k + 0.5 - hoop.y, pz + (car.pos.z - pz) * k - hoop.z); }
            }
            if (crate) out.crate = Math.min(out.crate, Math.hypot(car.pos.x - crate.x, car.pos.y + 0.5 - crate.y, car.pos.z - crate.z));
          }
          px = car.pos.x; py = car.pos.y; pz = car.pos.z;
        }
        if (pads) tr.boostPads.push(...pads);
        return out;
      };
      const plain = run('mudmuffin', true), fast = run('mudmuffin', false);
      note += ` | car plain ${plain.dist.toFixed(0)}u/${plain.air.toFixed(2)}s@${plain.launch.toFixed(0)} boosted ${fast.dist.toFixed(0)}u/${fast.air.toFixed(2)}s@${fast.launch.toFixed(0)} peak ${fast.peak.toFixed(1)}`;
      ok(fast.dist > 0 && Math.abs(fast.landLat) <= fast.landHW && !fast.off, id, tag + ': the boosted car does not land on the road');
      ok(fast.dist < r.flight - (r.hEnd > 0.3 ? r.len : r.crestU) + 6, id, `${tag}: the car flies further (${fast.dist.toFixed(0)}u) than the room validated for it`);
      const real = r.type !== 'mega' || carHasProfiles; // until the cars module reads exitSlope a mega launches like a wedge
      if (hoop && crate && real) {
        ok(fast.hoop < hoop.radius, id, `${tag}: boosted car misses the hoop by ${fast.hoop.toFixed(2)} (radius ${hoop.radius})`);
        ok(plain.crate < 2.2, id, `${tag}: plain jump misses the air crate by ${plain.crate.toFixed(2)}`);
        let hoopN = 0, crateN = 0;
        for (const c of CARS) { if (run(c.id, false).hoop < hoop.radius) hoopN++; if (run(c.id, true).crate < 2.5) crateN++; }
        ok(hoopN >= 6 && crateN >= 6, id, `${tag}: hoop reachable by ${hoopN}/8 cars boosted, crate by ${crateN}/8 plain`);
        note += ` | hoop miss ${fast.hoop.toFixed(2)}/${hoop.radius} (${hoopN}/8 cars), crate miss ${plain.crate.toFixed(2)} (${crateN}/8)`;
      } else if (hoop) note += ' | hoop / crate with the real car: waiting for ramps v2 in src/cars';
      if (r.type === 'mega' && carHasProfiles) ok(fast.air > 1.1 && fast.air < 1.5 && fast.peak > 5.5 && fast.peak < 7.6, id, `${tag}: real boosted flight ${fast.air.toFixed(2)} s, peak ${fast.peak.toFixed(1)}`);
      if (r.shortcut) {
        // free flight across the infield: every car class lands on the road with the strip, none without it
        if (!carHasProfiles) note += ' | SHORTCUT NOT VERIFIED with the real car (no car.freeFlight yet)';
        else for (const c of CARS) {
          const b = run(c.id, false), n = run(c.id, true);
          ok(b.dist > 0 && !b.off && Math.abs(b.landLat) <= b.landHW - 0.5, id, `${tag}: ${c.id} boosted misses the shortcut landing`);
          ok(n.off || n.dist === 0, id, `${tag}: ${c.id} makes the shortcut without the speed strip`);
        }
      }
    }
    flightNotes.push(note);
  }
  for (let a = 0; a < tr.ramps.length; a++) for (let b = a + 1; b < tr.ramps.length; b++) ok(Math.hypot(tr.ramps[a].x - tr.ramps[b].x, tr.ramps[a].z - tr.ramps[b].z) > 40, id, 'ramps too close');
  ok(tr.hoops.length >= 1, id, 'no hoops');
  tr.hoopHit(0); tr.update(1 / 60, 1);
  let hoopGroup = null;
  tr.group.traverse((o) => { if (o.isGroup && o.name === 'hoop' && !hoopGroup) hoopGroup = o; });
  ok(hoopGroup && hoopGroup.scale.x > 1.2, id, 'hoopHit does not animate the hoop');
  for (let k = 0; k < 90; k++) tr.update(1 / 60, 1 + k / 60);
  ok(hoopGroup && hoopGroup.scale.x < 1.08, id, 'hoop does not settle after a hit');
  ok(tr.ramps.filter((r) => r.shortcut).length === 0 || carHasProfiles || !Car, id, 'shortcut ramps need the real car to verify');

  // --- surfaces: 2-4 themed zones, surfaceAt agrees with them, and there is always a clean line past one
  ok(SURFACES && ['sand', 'ice', 'mud', 'carpet', 'spill'].every((k) => SURFACES[k] && SURFACES[k].grip > 0 && SURFACES[k].drag >= 0 && SURFACES[k].bump >= 0 && Number.isInteger(SURFACES[k].color)), 'index', 'SURFACES table');
  ok(tr.surfaces.length >= 2 && tr.surfaces.length <= 6, id, 'surface zone count ' + tr.surfaces.length);
  const hwAt = (t, b) => tr.sample(t, undefined, b).halfWidth;
  for (const z of tr.surfaces) {
    const zt = `surface '${z.name}'`, zb = z.branch;
    // (on a branch road every lookup goes through that branch)
    const surfaceAt = (t, lat) => tr.surfaceAt(t, lat, zb);
    const hwAt0 = hwAt;
    { const hwAt = (t) => hwAt0(t, zb);
    ok(SURFACES[z.kind] && z.grip === SURFACES[z.kind].grip && z.drag === SURFACES[z.kind].drag && z.bump >= 0 && z.bump <= 1 && Number.isInteger(z.color), id, zt + ': kind data');
    ok(z.length >= 12 && z.length <= 45 && z.width >= 3, id, `${zt}: size ${z.length.toFixed(0)} x ${z.width.toFixed(1)}`);
    const mid = z.t0 + z.span / 2, latMid = (z.lat0 + z.lat1) / 2;
    ok(surfaceAt(mid % 1, latMid) === z && surfaceAt((z.t0 + 1e-4) % 1, z.lat0 + 0.05) === z && surfaceAt((z.t0 + z.span - 1e-4) % 1, z.lat1 - 0.05) === z, id, zt + ': surfaceAt inside');
    ok(surfaceAt((z.t0 - 2 / L + 1) % 1, latMid) !== z && surfaceAt((z.t0 + z.span + 2 / L) % 1, latMid) !== z, id, zt + ': surfaceAt before / after');
    const hwz = hwAt(mid);
    if (z.lat0 > -hwz + 0.01) ok(surfaceAt(mid % 1, z.lat0 - 0.1) !== z, id, zt + ': surfaceAt left of the zone');
    else ok(surfaceAt(mid % 1, -hwz - 1) === z, id, zt + ': a zone at the kerb must cover the kerb strip');
    if (z.lat1 < hwz - 0.01) ok(surfaceAt(mid % 1, z.lat1 + 0.1) !== z, id, zt + ': surfaceAt right of the zone');
    else ok(surfaceAt(mid % 1, hwz + 1) === z, id, zt + ': a zone at the kerb must cover the kerb strip');
    // clean line: at every point of the zone the lanes not covered by ANY zone add up to a drivable gap
    let clean = Infinity;
    for (let k = 0; k <= 20; k++) {
      const t = (z.t0 + (z.span * k) / 20) % 1, hw = hwAt(t);
      let best = 0, runW = 0;
      for (let lat = -hw + 0.125; lat < hw; lat += 0.25) { if (surfaceAt(t, lat)) runW = 0; else { runW += 0.25; best = Math.max(best, runW); } }
      clean = Math.min(clean, best);
    }
    if (z.kind === 'ice' && id === 'snow') ok(clean === 0 || clean >= 4.5, id, zt + ': ice is either right across or leaves a real lane');
    else ok(clean >= 4.5, id, `${zt}: clean line only ${clean.toFixed(2)} wide`);
    z.clean = clean;
    // not on the grid, a ramp, a speed strip, or squeezing a static obstacle
    const dStart = Math.min(z.t0, 1 - z.t1) * L;
    ok(z.t0 < z.t1 && dStart > 35, id, zt + ': too close to the start / finish');
    const inZone = (x, zz, m) => { const p = tr.project(new THREE.Vector3(x, 0, zz)); if (p.branch !== zb) return false; let d = p.t - z.t0; if (d < 0) d += 1; let e = z.t0 - p.t; if (e < 0) e += 1; return (d <= z.span || e * L < m || (d - z.span) * L < m) && d < 0.5 + z.span && p.lateral > z.lat0 - m && p.lateral < z.lat1 + m; };
    for (const r of tr.ramps) for (const u of [0, r.len / 2, r.len]) ok(!inZone(rampPt(r, u, 0).x, rampPt(r, u, 0).z, r.hw), id, zt + ': under a ramp');
    for (const b of tr.boostPads) ok(!inZone(b.x, b.z, 1), id, zt + ': under a speed strip');
    for (const o of tr.obstacles) { const p = tr.project(new THREE.Vector3(o.x, 0, o.z)); if (p.branch !== zb) continue; let d = p.t - z.t0; if (d < 0) d += 1; ok(!(d <= z.span + 6 / L || 1 - d < 6 / L), id, zt + ': a static obstacle stands in / beside it'); }
  } }
  ok(tr.surfaceAt(0, 0) === null && tr.surfaceAt(0.999, 0) === null, id, 'surface on the start line');
  const sf0 = performance.now();
  for (let k = 0; k < 200000; k++) tr.surfaceAt((k * 0.618) % 1, ((k % 13) - 6));
  const surfaceNs = ((performance.now() - sf0) / 200000) * 1e6;
  ok(surfaceNs < 400, id, 'surfaceAt is slow: ' + surfaceNs.toFixed(0) + ' ns');

  // --- moving hazards: pure in time, periodic, telegraphed, fair
  ok(tr.hazards.length >= 1 && tr.hazards.length <= 2, id, 'hazard count ' + tr.hazards.length);
  const snap = () => tr.hazards.map((h) => [h.x, h.y, h.z, h.vx, h.vz, h.active, h.warn].join(','));
  const hazNotes = [];
  tr.hazards.forEach((h, hi) => {
    const ht = `hazard '${h.kind}'`;
    for (const k of ['kind', 'name', 'x', 'y', 'z', 'radius', 'vx', 'vz', 'mode', 'active', 'warn']) ok(h[k] !== undefined, id, `${ht}: missing ${k}`);
    ok((h.mode === 'bump' || h.mode === 'spin') && h.radius > 0.6 && h.radius < 2.6 && h.period > 3 && h.period < 30, id, ht + ': mode / radius / period');
    // pure function of the clock, whatever happened before; scenery updates do not move it
    tr.setHazardTime(3.21); const a = snap()[hi];
    tr.setHazardTime(977.5); tr.update(1 / 60, 5); tr.setHazardTime(-4); tr.setHazardTime(3.21);
    ok(snap()[hi] === a, id, ht + ': not a pure function of the hazard clock');
    tr.setHazardTime(3.21 + h.period);
    const b = [h.x, h.z, h.active, h.warn];
    tr.setHazardTime(3.21);
    ok(Math.hypot(b[0] - h.x, b[1] - h.z) < 1e-6 && b[2] === h.active && b[3] === h.warn, id, ht + ': not periodic');
    // one period in small steps
    const dt = 0.02, n = Math.round(h.period / dt);
    let activeT = 0, warnT = 0, minGap = Infinity, maxStep = 0, velErr = 0, warnRun = 0, minWarn = Infinity, entries = 0, sneaky = 0, offRoadActive = 0, longest = 0, runA = 0;
    let px = null, pz = null, pvx = 0, pvz = 0, wasActive = null;
    for (let k = 0; k <= n + 5; k++) {
      tr.setHazardTime(k * dt);
      ok(Number.isFinite(h.x + h.y + h.z + h.vx + h.vz), id, ht + ': NaN');
      const p = tr.project(new THREE.Vector3(h.x, 0, h.z), h.t), hw = hwAt(p.t), reach = hw + 1.3;
      const onRoad = Math.abs(p.lateral) - h.radius < reach;
      if (h.active) {
        activeT += dt; runA += dt; longest = Math.max(longest, runA);
        if (!onRoad) offRoadActive++;
        if (Math.abs(p.lateral) < hw + 1.5) ok(Math.abs(h.y - p.y) < 1.6, id, ht + ': floats over the road');
        // room to drive around it: the wider side, less a car's width of margin
        minGap = Math.min(minGap, Math.max(hw - (p.lateral + h.radius), hw + (p.lateral - h.radius)));
      } else { runA = 0; if (onRoad && Math.hypot(h.vx, h.vz) > 0.01) sneaky++; }
      if (h.warn) { warnT += dt; warnRun += dt; ok(!h.active, id, ht + ': warn and active together'); }
      if (h.path === 'cross' && h.vx === 0 && h.vz === 0) ok(!h.active && Math.abs(h.y) < 1e-6 && Math.abs(p.lateral) > hw + 1.5 + h.radius, id, ht + ': must wait on the ground, outside the barrier');
      if (wasActive === false && h.active) { entries++; minWarn = Math.min(minWarn, warnRun); }
      if (!h.warn) warnRun = 0;
      if (px !== null) {
        const step = Math.hypot(h.x - px, h.z - pz);
        maxStep = Math.max(maxStep, step);
        if (pvx === h.vx && pvz === h.vz) velErr = Math.max(velErr, Math.abs(step / dt - Math.hypot(h.vx, h.vz)));   // (not across a start / stop)
      }
      px = h.x; pz = h.z; pvx = h.vx; pvz = h.vz; wasActive = h.active;
    }
    ok(maxStep < 16 * dt + 1e-6, id, `${ht}: jumps ${maxStep.toFixed(2)} in one step`);
    ok(velErr < 1.2, id, `${ht}: vx / vz do not match its motion (${velErr.toFixed(2)})`);
    ok(offRoadActive === 0 && sneaky === 0, id, `${ht}: active flag wrong (${offRoadActive} off-road, ${sneaky} on-road while inactive)`);
    ok(minGap >= 3.4, id, `${ht}: leaves only ${minGap.toFixed(2)} to drive around`);
    if (h.path === 'cross') {
      ok(entries === 2 && minWarn > 1.0 && minWarn < 1.5, id, `${ht}: ${entries} crossings per period, telegraph ${minWarn.toFixed(2)} s`);
      ok(activeT / h.period < 0.5 && longest < 3.2 && h.period - activeT > 6, id, `${ht}: on the road ${(100 * activeT / h.period).toFixed(0)}% of the time (${longest.toFixed(1)} s at a time)`);
    } else ok(Math.abs(activeT - (n + 6) * dt) < 0.1, id, ht + ': a hazard that lives on the road is always active');
    // placed fairly: away from the start, ramps and speed strips; parks clear of scenery
    ok(h.t * L > 60 && (1 - h.t) * L > 60, id, ht + ': too close to the start');
    const c = tr.sample(h.t).pos;
    for (const r of tr.ramps) ok(Math.hypot(r.x - c.x, r.z - c.z) > 30 && Math.hypot(r.x + r.fx * r.flight - c.x, r.z + r.fz * r.flight - c.z) > 12, id, ht + ': at a ramp / landing');
    for (const bp of tr.boostPads) ok(Math.hypot(bp.x - c.x, bp.z - c.z) > 12, id, ht + ': at a speed strip');
    for (const o of tr.obstacles) ok(Math.hypot(o.x - c.x, o.z - c.z) > 14, id, ht + ': at a static obstacle');
    for (const z of tr.surfaces) { let d = h.t - z.t0; if (d < 0) d += 1; ok(d > z.span + 8 / L && 1 - d > 8 / L, id, `${ht}: on surface '${z.name}'`); }
    for (let k = 0; k <= n; k += 5) {
      tr.setHazardTime(k * dt);
      for (const f of tr.debug.footprints) if (f.r >= 1.5 && !f.name.startsWith('hazard') && Math.hypot(f.x - h.x, f.z - h.z) < f.r + h.radius * 0.8) { fail(id, `${ht}: runs through scenery '${f.name}'`); k = n; break; }
    }
    hazNotes.push(`${h.kind} (${h.path}, ${h.mode}) period ${h.period.toFixed(1)}s, on road ${(100 * activeT / h.period).toFixed(0)}%, warn ${Number.isFinite(minWarn) ? minWarn.toFixed(2) + 's' : '-'}, gap ${minGap.toFixed(1)}`);
  });
  tr.setHazardTime(2);
  tr.setHazardsEnabled(false);
  let hazVisible = 0;
  tr.group.traverse((o) => { if (o.isGroup && o.name === 'hazard' && o.visible) hazVisible++; });
  for (let k = 0; k < 400; k++) { tr.setHazardTime(k * 0.05); ok(tr.hazards.every((h) => !h.active && !h.warn), id, 'disabled hazards must stay inactive'); }
  ok(hazVisible === 0, id, 'disabled hazards must be hidden');
  tr.setHazardsEnabled(true);
  tr.setHazardTime(2);
  tr.group.traverse((o) => { if (o.isGroup && o.name === 'hazard' && o.visible) hazVisible++; });
  ok(hazVisible === tr.hazards.length, id, 'hazards do not come back when re-enabled');
  tr.setHazardTime(0);

  // --- kickable props: light, on the road, away from the start, ramps and pads, each a movable group
  ok(Array.isArray(tr.kickables) && tr.kickables.length >= 2 && tr.kickables.length <= 8, id, 'kickable count ' + (tr.kickables || []).length);
  for (const k of tr.kickables || []) {
    const p = tr.project(new THREE.Vector3(k.x, 0, k.z));
    ok(Math.abs(p.lateral) + k.radius < p.halfWidth - 0.5, id, `kickable ${k.kind} off road`);
    ok(Math.abs(k.y - p.y) < 0.05, id, `kickable ${k.kind} y`);
    ok(p.t * L > 30 && (1 - p.t) * L > 40, id, `kickable ${k.kind} too close to the start`);
    ok(k.mass > 0 && k.mass < 0.5 && k.rest > 0 && k.height >= k.rest && k.bounce >= 0 && k.bounce < 1, id, `kickable ${k.kind} params`);
    ok(!tr.rampContact(k.x, k.z, k.radius + 2), id, `kickable ${k.kind} on a ramp`);
    for (const b of tr.boostPads) ok(Math.hypot(b.x - k.x, b.z - k.z) > b.radius + k.radius + 1, id, `kickable ${k.kind} on a boost pad`);
    for (const o of tr.obstacles) ok(Math.hypot(o.x - k.x, o.z - k.z) > o.radius + k.radius + 2, id, `kickable ${k.kind} touches an obstacle`);
    ok(k.mesh && k.mesh.isGroup && k.mesh.parent === tr.group && k.mesh.children.length > 0, id, `kickable ${k.kind} mesh`);
    ok(Math.abs(k.mesh.position.y - (k.y + k.rest)) < 1e-6 && Math.hypot(k.mesh.position.x - k.x, k.mesh.position.z - k.z) < 1e-6, id, `kickable ${k.kind} pivot`);
    // geometry is centred on the pivot (within its size)
    const bb = new THREE.Box3();
    for (const m of k.mesh.children) { m.geometry.computeBoundingBox(); bb.union(m.geometry.boundingBox); }
    ok(bb.min.y > -k.rest - 0.6 && bb.max.y < k.height - k.rest + 0.6 && Math.max(-bb.min.x, bb.max.x, -bb.min.z, bb.max.z) < k.radius * 2 + 0.6, id, `kickable ${k.kind} geometry not centred`);
  }

  // --- scenery footprints: everything decorative must be outside the drivable band (and outside the barrier)
  const obstacleSet = tr.obstacles;
  let worst = Infinity, worstName = '';
  for (const f of tr.debug.footprints) {
    const p = tr.project(f);
    const s = tr.sample(p.t, undefined, p.branch);
    const dist = Math.hypot(f.x - s.pos.x, f.z - s.pos.z);
    const clear = dist - f.r - p.halfWidth;
    if (clear < worst) { worst = clear; worstName = f.name; }
    if (clear < tr.wallOffset) {
      const listed = obstacleSet.some((o) => Math.hypot(o.x - f.x, o.z - f.z) < 0.5);
      if (!listed) fail(id, `scenery '${f.name}' at (${f.x.toFixed(1)}, ${f.z.toFixed(1)}) r=${f.r} intrudes: clearance to road edge ${clear.toFixed(2)}`);
    }
  }
  // --- mesh level check: any mesh vertex below 4.5 units above the road and inside the band? (catches unregistered props)
  let intruders = 0;
  const allowed = new Set(['road', 'startline', 'boostpad', 'ground', 'rug', 'sky', 'wet-sand', 'ramp', 'kickable', 'hoop', 'surface', 'hazard', 'hazard-fx']);
  const obstacleNear = (x, z) => tr.obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.radius + 1.2);
  tr.group.updateMatrixWorld(true);
  const m4 = new THREE.Matrix4();
  tr.group.traverse((o) => {
    if (!o.isMesh || allowed.has(o.name)) return;
    const pos = o.geometry.attributes.position;
    const inst = o.isInstancedMesh ? o.count : 1;
    for (let n = 0; n < inst; n++) {
      if (o.isInstancedMesh) { o.getMatrixAt(n, m4); m4.premultiply(o.matrixWorld); } else m4.copy(o.matrixWorld);
      const step = o.isInstancedMesh ? Math.max(1, pos.count >> 2) : 1;
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m4);
        if (Math.abs(v.x) > 150 || Math.abs(v.z) > 110) continue;
        const p = tr.project(v);
        const s = tr.sample(p.t, undefined, p.branch);
        const dist = Math.hypot(v.x - s.pos.x, v.z - s.pos.z);
        if (dist < p.halfWidth - 0.02 && v.y < p.y + 4.5 && v.y > p.y - 0.2 && !obstacleNear(v.x, v.z)) {
          if (intruders < 5) console.log(`    intruding vertex of '${o.name}' at (${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)}) lateral ${p.lateral.toFixed(2)} t=${p.t.toFixed(3)}`);
          intruders++;
        }
      }
    }
  });
  ok(intruders === 0, id, `${intruders} mesh vertices inside the drivable band below 4.5 units`);

  // --- lights + update + dispose
  let dirShadow = 0, shadowLights = 0;
  tr.group.traverse((o) => { if (o.isLight && o.castShadow) { shadowLights++; if (o.isDirectionalLight) dirShadow++; } });
  ok(shadowLights === 1 && dirShadow === 1, id, 'exactly one shadow-casting directional light');
  ok(tr.sun.isDirectionalLight && tr.sun.shadow.mapSize.x === 2048, id, 'sun');
  for (let k = 0; k < 5; k++) tr.update(1 / 60, k / 60);
  tr.followShadow(new THREE.Vector3(10, 0, 10), 70);

  const d = tr.debug;
  drawCalls[id] = d.meshCount;
  ok(d.meshCount <= 90, id, 'draw calls ' + d.meshCount + ' (budget 300, keep tracks under 90)');
  console.log(`${failures ? '✗' : '✓'} ${id.padEnd(8)} "${tr.name}"  len ${L.toFixed(0)}  hw ${minHW.toFixed(1)}-${maxHW.toFixed(1)}  y ${minY.toFixed(2)}..${maxY.toFixed(2)}  slope ${slopeDeg.toFixed(1)}°  minR ${minR.toFixed(1)}  minGap ${minSep.toFixed(1)}  samples ${tr.samples}`);
  console.log(`    meshes(draw calls) ${d.meshCount}  lights ${d.lightCount}  tris ${d.triangles}  footprints ${d.footprints.length} (tightest '${worstName}' ${worst.toFixed(2)})  pickups ${tr.pickupSpots.length}  boosts ${tr.boostPads.length}  obstacles ${tr.obstacles.length}  ramps ${tr.ramps.length}  kickables ${tr.kickables.length}`);
  console.log(`    ramps: ${flightNotes.join('\n           ')}`);
  console.log(`    hoops ${tr.hoops.length}  air crates ${tr.pickupSpots.filter((p) => p.air).length}  surfaces: ${tr.surfaces.map((z) => `${z.name} [${z.kind} ${z.length.toFixed(0)}x${z.width.toFixed(1)}, clean ${z.clean.toFixed(1)}]`).join(', ')}  (surfaceAt ${surfaceNs.toFixed(0)} ns)`);
  console.log(`    hazards: ${hazNotes.join(' | ')}   features: ${meta.features.join(', ')}`);
  console.log(`    project: hinted ${hintedUs.toFixed(2)}µs  global ${globalUs.toFixed(2)}µs  roundtrip Δt ${maxDt.toExponential(1)}u lat ${maxLat.toExponential(1)}  build ${buildMs.toFixed(0)}ms`);
    console.log(`    branches: ${brStats.join("  |  ")}`);
  tr.dispose();
  tr.dispose();
}
console.log(`\ndraw calls per track: ${Object.entries(drawCalls).map(([k, v]) => `${k} ${v}`).join(', ')}   car: ${Car ? (carHasProfiles ? 'ramps v2 (profile ramps, freeFlight)' : 'pre-v2 (wedge launch only)') : 'not importable'}`);
console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL TRACK CHECKS PASSED');
process.exit(failures ? 1 : 0);
