// Shared track builder: centerline, road ribbon, kerbs, walls, gantry, chevrons, boost pads,
// jump ramps, start grid, pickups, kickable props, lighting helpers and the scenery placement context.
import * as THREE from 'three';
import { Batch, QuadSoup, makeRng, canvasTex, col, disposeObject } from './util.js';
import * as TX from './textures.js';
import { addLife } from './life.js';

const TAU = Math.PI * 2;
export const ROAD_BASE_Y = 0.12;

// ---------------------------------------------------------------------------------------------
// Centerline
// ---------------------------------------------------------------------------------------------

/** Turn a polygon of waypoints into Catmull-Rom control points with filleted (rounded) corners. */
function controlPoints(def) {
  const W = def.waypoints.map((w) => ({
    x: w[0], z: w[1], y: w[2] || 0,
    r: (w[3] && w[3].r) || def.cornerRadius,
    w: (w[3] && w[3].w) || def.halfWidth,
  }));
  const n = W.length;
  const corners = [];
  for (let i = 0; i < n; i++) {
    const A = W[(i + n - 1) % n], P = W[i], B = W[(i + 1) % n];
    let d1x = P.x - A.x, d1z = P.z - A.z, d2x = B.x - P.x, d2z = B.z - P.z;
    const l1 = Math.hypot(d1x, d1z), l2 = Math.hypot(d2x, d2z);
    d1x /= l1; d1z /= l1; d2x /= l2; d2z /= l2;
    const cross = d1x * d2z - d1z * d2x, dot = d1x * d2x + d1z * d2z;
    const theta = Math.atan2(Math.abs(cross), dot);
    const sign = cross >= 0 ? 1 : -1;
    const T = P.r * Math.tan(theta / 2);
    corners.push({
      P, d1x, d1z, d2x, d2z, theta, sign, T,
      sx: P.x - d1x * T, sz: P.z - d1z * T, ex: P.x + d2x * T, ez: P.z + d2z * T,
    });
  }
  const pts = [];
  let startIndex = 0;
  for (let i = 0; i < n; i++) {
    const c = corners[i], P = c.P, r = P.r;
    const cx = c.sx - c.d1z * c.sign * r, cz = c.sz + c.d1x * c.sign * r;
    const a0 = Math.atan2(c.sz - cz, c.sx - cx);
    const steps = Math.max(2, Math.ceil(c.theta / (Math.PI / 14)));
    for (let k = 0; k <= steps; k++) {
      const a = a0 + (c.sign * c.theta * k) / steps;
      pts.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, y: P.y, w: P.w });
    }
    const nx = corners[(i + 1) % n];
    const len = Math.hypot(nx.sx - c.ex, nx.sz - c.ez);
    const along = (nx.sx - c.ex) * c.d2x + (nx.sz - c.ez) * c.d2z;
    if (along < 2) throw new Error(`track ${def.id}: fillets overlap on edge ${i} (free straight ${along.toFixed(1)})`);
    let fr = [];
    if (len > 9) {
      const lead = 3.5 / len;
      fr.push(lead);
      const m = Math.ceil(len / 26);
      for (let j = 1; j < m; j++) fr.push(j / m);
      fr.push(1 - lead);
    } else {
      fr.push(0.5);
    }
    let startF = -1;
    if (i === 0) {
      startF = def.startFrac ?? 0.5;
      fr = fr.filter((f) => Math.abs(f - startF) * len > 5);
      fr.push(startF);
    }
    fr.sort((a, b) => a - b);
    for (const f of fr) {
      if (f === startF) startIndex = pts.length;
      pts.push({
        x: c.ex + (nx.sx - c.ex) * f, z: c.ez + (nx.sz - c.ez) * f,
        y: P.y + (nx.P.y - P.y) * f, w: P.w + (nx.P.w - P.w) * f,
      });
    }
  }
  return pts.slice(startIndex).concat(pts.slice(0, startIndex));
}

function smoothWrap(arr, R, passes) {
  const N = arr.length;
  let a = arr, b = new Float64Array(N);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let k = -R; k <= R; k++) s += a[(i + k + N) % N];
      b[i] = s / (2 * R + 1);
    }
    const t = a; a = b; b = t;
  }
  if (a !== arr) arr.set(a);
}

export function buildCenterline(def) {
  if (def._line) return def._line;
  const ctrl = controlPoints(def);
  const n = ctrl.length;
  const curve = new THREE.CatmullRomCurve3(ctrl.map((p) => new THREE.Vector3(p.x, p.y, p.z)), true, 'centripetal');
  const M = 8000;
  const dx = new Float64Array(M + 1), dy = new Float64Array(M + 1), dz = new Float64Array(M + 1), dw = new Float64Array(M + 1);
  const cum = new Float64Array(M + 1);
  const v = new THREE.Vector3();
  for (let k = 0; k <= M; k++) {
    const t = k / M;
    curve.getPoint(t, v);
    dx[k] = v.x; dy[k] = v.y; dz[k] = v.z;
    const f = t * n, i0 = Math.floor(f) % n;
    let a = f - Math.floor(f);
    a = a * a * (3 - 2 * a);
    dw[k] = ctrl[i0].w + (ctrl[(i0 + 1) % n].w - ctrl[i0].w) * a;
    if (k > 0) cum[k] = cum[k - 1] + Math.hypot(dx[k] - dx[k - 1], dz[k] - dz[k - 1]);
  }
  const L = cum[M];
  const N = Math.max(600, Math.min(1200, Math.round(L / 0.7)));
  const seg = L / N;
  const px = new Float64Array(N), py = new Float64Array(N), pz = new Float64Array(N), hw = new Float64Array(N);
  let k = 0;
  for (let i = 0; i < N; i++) {
    const s = i * seg;
    while (k < M - 1 && cum[k + 1] < s) k++;
    const d = cum[k + 1] - cum[k];
    const a = d > 1e-9 ? (s - cum[k]) / d : 0;
    px[i] = dx[k] + (dx[k + 1] - dx[k]) * a;
    py[i] = dy[k] + (dy[k + 1] - dy[k]) * a;
    pz[i] = dz[k] + (dz[k + 1] - dz[k]) * a;
    hw[i] = dw[k] + (dw[k + 1] - dw[k]) * a;
  }
  // height profile: smooth the waypoint heights, add humps, lift above the ground plane
  const R = Math.max(2, Math.round(7 / seg));
  smoothWrap(py, R, 3);
  smoothWrap(hw, R, 2);
  for (const h of def.humps || []) {
    const c = h.at * L, half = h.len / 2;
    for (let i = 0; i < N; i++) {
      let d = Math.abs(i * seg - c);
      if (d > L / 2) d = L - d;
      if (d < half) py[i] += h.h * 0.5 * (1 + Math.cos((Math.PI * d) / half));
    }
  }
  let minY = Infinity;
  for (let i = 0; i < N; i++) minY = Math.min(minY, py[i]);
  for (let i = 0; i < N; i++) py[i] += ROAD_BASE_Y - Math.min(0, minY);

  const tx = new Float64Array(N), ty = new Float64Array(N), tz = new Float64Array(N);
  const rx = new Float64Array(N), rz = new Float64Array(N), head = new Float64Array(N), curv = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const a = (i + N - 1) % N, b = (i + 1) % N;
    const ex = px[b] - px[a], ey = py[b] - py[a], ez = pz[b] - pz[a];
    const l = Math.hypot(ex, ey, ez), lh = Math.hypot(ex, ez);
    tx[i] = ex / l; ty[i] = ey / l; tz[i] = ez / l;
    rx[i] = -ez / lh; rz[i] = ex / lh;
    head[i] = Math.atan2(ex, ez);
  }
  let maxHW = 0, cxs = 0, czs = 0;
  for (let i = 0; i < N; i++) {
    let d = head[(i + 2) % N] - head[(i + N - 2) % N];
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    curv[i] = d / (4 * seg);
    maxHW = Math.max(maxHW, hw[i]);
    cxs += px[i]; czs += pz[i];
  }
  const cx = cxs / N, cz = czs / N;
  let radius = 0;
  for (let i = 0; i < N; i++) radius = Math.max(radius, Math.hypot(px[i] - cx, pz[i] - cz));
  const line = { N, L, seg, px, py, pz, hw, tx, ty, tz, rx, rz, head, curv, maxHW, cx, cz, radius, closed: true, index: -1, t0: 0, t1: 1 };
  def._line = line;
  return line;
}

// ---------------------------------------------------------------------------------------------
// Branches: alternative roads that leave the main loop at main t = `from` and join it again at `to`.
//   def.branches: [{ name, from, to, waypoints: [[x, z, { r }?], ...], halfWidth, cornerRadius,
//                    lead, leadOut, humps: [{ at, h, len }], road: { style }, sign, ...features }]
// A branch starts ON the main centreline, along the main tangent, runs `lead` units, then follows its
// filleted waypoints and comes back the same way, so both roads overlap at the ends and split in a Y.
// Positions on a branch report the main-loop t they stand for (main's own t where the two roads overlap,
// linear in branch length in between), so lap counting, positions and progress work unchanged; `branch`
// says which road it is.
// ---------------------------------------------------------------------------------------------

/** Distance along the curve between consecutive samples of a branch line and its framing. */
function frameOpenLine(line) {
  const { N, seg, px, py, pz } = line;
  const tx = new Float64Array(N), ty = new Float64Array(N), tz = new Float64Array(N);
  const rx = new Float64Array(N), rz = new Float64Array(N), head = new Float64Array(N), curv = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1);
    const ex = px[b] - px[a], ey = py[b] - py[a], ez = pz[b] - pz[a];
    const l = Math.hypot(ex, ey, ez), lh = Math.hypot(ex, ez);
    tx[i] = ex / l; ty[i] = ey / l; tz[i] = ez / l;
    rx[i] = -ez / lh; rz[i] = ex / lh;
    head[i] = Math.atan2(ex, ez);
  }
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 2), b = Math.min(N - 1, i + 2);
    let d = head[b] - head[a];
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    curv[i] = b > a ? d / ((b - a) * seg) : 0;
  }
  Object.assign(line, { tx, ty, tz, rx, rz, head, curv });
}

/** Branch centrelines of a track (cached on the def, like the main line). */
export function buildBranches(def) {
  if (def._branches) return def._branches;
  const main = buildCenterline(def);
  const out = (def.branches || []).map((b, index) => buildBranchLine(def, main, b, index));
  def._branches = out;
  return out;
}

function buildBranchLine(def, main, b, index) {
  const tag = `track ${def.id}: branch ${index}${b.name ? ` '${b.name}'` : ''}`;
  const t0 = b.from, t1 = b.to;
  if (!(t0 > 0.03 && t1 < 0.97 && t1 - t0 > 0.04)) throw new Error(`${tag}: needs 0.03 < from < to < 0.97`);
  const sm = makeSample(main, []);
  const s0 = sm(t0), s1 = sm(t1);
  const hl0 = Math.hypot(s0.tangent.x, s0.tangent.z), hl1 = Math.hypot(s1.tangent.x, s1.tangent.z);
  const T0x = s0.tangent.x / hl0, T0z = s0.tangent.z / hl0, T1x = s1.tangent.x / hl1, T1z = s1.tangent.z / hl1;
  const hwB = b.halfWidth ?? Math.round(def.halfWidth * 0.8 * 2) / 2;
  const R = b.cornerRadius || def.cornerRadius;
  const lead0 = b.lead ?? 24, lead1 = b.leadOut ?? lead0;
  // ---- polyline: junction, lead-in corner, waypoints, lead-out corner, junction ----
  const V = [{ x: s0.pos.x, z: s0.pos.z, r: 0 }, { x: s0.pos.x + T0x * lead0, z: s0.pos.z + T0z * lead0, r: b.leadRadius || R }];
  for (const w of b.waypoints || []) V.push({ x: w[0], z: w[1], r: (w[2] && w[2].r) || R });
  V.push({ x: s1.pos.x - T1x * lead1, z: s1.pos.z - T1z * lead1, r: b.leadRadius || R }, { x: s1.pos.x, z: s1.pos.z, r: 0 });
  const C = [];
  for (let i = 1; i < V.length - 1; i++) {
    const A = V[i - 1], P = V[i], B = V[i + 1];
    let d1x = P.x - A.x, d1z = P.z - A.z, d2x = B.x - P.x, d2z = B.z - P.z;
    const l1 = Math.hypot(d1x, d1z), l2 = Math.hypot(d2x, d2z);
    d1x /= l1; d1z /= l1; d2x /= l2; d2z /= l2;
    const cross = d1x * d2z - d1z * d2x, dot = d1x * d2x + d1z * d2z;
    const theta = Math.atan2(Math.abs(cross), dot), sign = cross >= 0 ? 1 : -1;
    const T = P.r * Math.tan(theta / 2);
    C.push({ P, d1x, d1z, d2x, d2z, theta, sign, T, sx: P.x - d1x * T, sz: P.z - d1z * T });
  }
  for (let k = 0; k < V.length - 1; k++) {
    const len = Math.hypot(V[k + 1].x - V[k].x, V[k + 1].z - V[k].z);
    const used = (k > 0 ? C[k - 1].T : 0) + (k < C.length ? C[k].T : 0);
    if (len - used < 1) throw new Error(`${tag}: corners overlap on leg ${k} (free straight ${(len - used).toFixed(1)}; lower the radius or move a waypoint)`);
  }
  const pts = [[V[0].x, V[0].z]];
  for (const c of C) {
    if (c.theta < 1e-4) { pts.push([c.P.x, c.P.z]); continue; }
    const r = c.P.r;
    const cx = c.sx - c.d1z * c.sign * r, cz = c.sz + c.d1x * c.sign * r;
    const a0 = Math.atan2(c.sz - cz, c.sx - cx);
    const steps = Math.max(2, Math.ceil((c.theta * r) / 0.8));
    for (let k = 0; k <= steps; k++) {
      const a = a0 + (c.sign * c.theta * k) / steps;
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
  }
  pts.push([V[V.length - 1].x, V[V.length - 1].z]);
  // ---- uniform resample by arc length ----
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  const L = cum[cum.length - 1];
  const N = Math.max(40, Math.round(L / 0.7)) + 1, seg = L / (N - 1);
  const px = new Float64Array(N), py = new Float64Array(N), pz = new Float64Array(N), hw = new Float64Array(N).fill(hwB);
  for (let i = 0, k = 0; i < N; i++) {
    const s = i * seg;
    while (k < pts.length - 2 && cum[k + 1] < s) k++;
    const d = cum[k + 1] - cum[k], a = d > 1e-9 ? Math.min(1, Math.max(0, (s - cum[k]) / d)) : 0;
    px[i] = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * a;
    pz[i] = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * a;
  }
  // ---- heights: exactly the main road's where the two overlap, its own profile once clear of it ----
  const edgeTot = (def.edge?.kerb ?? 0.9) + (def.edge?.wall ?? 0.6);
  const projY = new Float64Array(N), projLat = new Float64Array(N), projT = new Float64Array(N);
  const pr = {};
  let hint = t0 * main.N, iA = -1, iB = -1, iS = -1, iJ = -1;
  for (let i = 0; i < N; i++) {
    nearestOnLine(main, px[i], pz[i], hint, MAIN_WIN(main), (main.maxHW * 2 + 15) ** 2, true, pr);
    hint = pr.idx;
    projY[i] = pr.y; projLat[i] = pr.lateral;
    let pt = pr.idx / main.N;
    if (pt < t0 - 0.5) pt += 1; else if (pt > t0 + 0.5) pt -= 1;
    projT[i] = pt;
    if (Math.abs(pr.lateral) > pr.hw + hwB + 2 * edgeTot) { if (iA < 0) iA = i; iB = i; }
    if (Math.abs(pr.lateral) > pr.hw + hwB) { if (iS < 0) iS = i; iJ = i; }     // the two road surfaces apart
  }
  if (iA < 0 || iB - iA < 10) throw new Error(`${tag}: never gets clear of the main road`);
  const sA = iA * seg, sB = iB * seg, blend = Math.min(18, (sB - sA) / 3);
  const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  // (the main road's height under a branch is a little stepped where the branch runs off-centre round a bend -
  // points on the outside project onto the same main sample - so the branch follows a lightly smoothed copy:
  // no little hops; exact at its two ends, where it starts and finishes on the main road's centre line)
  const RY = Math.max(1, Math.round(3 / seg)), projYs = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    let sum = 0, wsum = 0;
    for (let j = Math.max(0, i - RY), e = Math.min(N - 1, i + RY); j <= e; j++) { const w = RY + 1 - Math.abs(j - i); sum += projY[j] * w; wsum += w; }
    projYs[i] = sum / wsum;
  }
  for (let i = 0; i < N; i++) {
    const s = i * seg;
    const k = smooth((s - sA) / blend) * smooth((sB - s) / blend);
    const base = projY[i] + (projYs[i] - projY[i]) * smooth((Math.min(i, N - 1 - i) - RY) / RY);
    let own = projY[iA] + ((projY[iB] - projY[iA]) * Math.min(1, Math.max(0, (s - sA) / (sB - sA))));
    for (const h of b.humps || []) {
      const d = Math.abs(s - h.at * L), half = h.len / 2;
      if (d < half) own += h.h * 0.5 * (1 + Math.cos((Math.PI * d) / half));
    }
    py[i] = Math.max(ROAD_BASE_Y, base * (1 - k) + own * k);
  }
  // ---- racing parameter along it: the main road's own t while the branch runs on top of it (so progress does
  // not skip where a car changes road), stretched evenly over the part that leaves it ----
  const tb = new Float64Array(N);
  let jA = 0, jB = N - 1;
  // (followed for as long as any of the branch road overlaps the main road: a car can be handed over there)
  const reachM = main.maxHW + hwB;
  while (jA < N - 1 && Math.abs(projLat[jA + 1]) <= reachM && projT[jA + 1] > projT[jA]) jA++;
  while (jB > jA + 1 && Math.abs(projLat[jB - 1]) <= reachM && projT[jB - 1] < projT[jB]) jB--;
  const tA = jA === 0 ? t0 : projT[jA], tB = jB === N - 1 ? t1 : projT[jB];
  if (!(tB > tA)) throw new Error(`${tag}: its ends do not run forward along the main road`);
  for (let i = 0; i < N; i++) {
    if (i <= jA) tb[i] = i === 0 ? t0 : projT[i];
    else if (i >= jB) tb[i] = i === N - 1 ? t1 : projT[i];
    else tb[i] = tA + ((tB - tA) * (i - jA)) / (jB - jA);
  }
  for (let i = 1; i < N; i++) if (!(tb[i] > tb[i - 1])) tb[i] = tb[i - 1] + 1e-9;
  if (tb[N - 1] > t1) throw new Error(`${tag}: racing parameter runs past its end`);
  tb[N - 1] = t1;
  const line = {
    N, L, seg, px, py, pz, hw, tb, maxHW: hwB, closed: false, index, t0, t1, name: b.name || `Branch ${index + 1}`, def: b,
    sA, sB, side: Math.sign(projLat[iA]) || 1, sideOut: Math.sign(projLat[iB]) || 1, span: (t1 - t0) * main.L,
    tSplit: tb[iS], tJoin: tb[iJ],
  };
  frameOpenLine(line);
  return line;
}

const MAIN_WIN = (line) => Math.max(24, Math.round(line.N * 0.04));

/** Branch: racing parameter t at fractional sample index f. */
export function branchT(B, f) {
  if (f <= 0) return B.tb[0];
  if (f >= B.N - 1) return B.tb[B.N - 1];
  const i = Math.floor(f), a = f - i;
  return B.tb[i] + (B.tb[i + 1] - B.tb[i]) * a;
}
/** Branch: fractional sample index at racing parameter t (t0 <= t <= t1). */
export function branchIndex(B, t) {
  const tb = B.tb;
  if (t <= tb[0]) return 0;
  if (t >= tb[B.N - 1]) return B.N - 1;
  let lo = 0, hi = B.N - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tb[m] <= t) lo = m; else hi = m; }
  return lo + (t - tb[lo]) / (tb[hi] - tb[lo]);
}

/**
 * Nearest point of a line (main loop or branch) to (x, z), written to `r`: idx (fractional sample index),
 * lateral, y, hw, rx/rz (unit right vector there), beyond (an open line's end was passed), d2.
 * hint >= 0: search a window of ±win samples around that index first; when nothing there is within far2,
 * search the whole line if `global`, else return false. hint < 0: global search (coarse-to-fine on branches).
 */
function nearestOnLine(line, x, z, hint, win, far2, global, r) {
  const { N, px, pz, closed } = line;
  let best = -1, bd = Infinity;
  if (hint >= 0) {
    const c = Math.round(hint);
    for (let k = -win; k <= win; k++) {
      let i = c + k;
      if (closed) { if (i < 0) i += N; else if (i >= N) i -= N; } else if (i < 0 || i >= N) continue;
      const ex = x - px[i], ez = z - pz[i], d = ex * ex + ez * ez;
      if (d < bd) { bd = d; best = i; }
    }
    if (bd > far2) { if (!global) return false; best = -1; }
  }
  if (best < 0) {
    bd = Infinity;
    if (closed) {
      for (let i = 0; i < N; i++) {
        const ex = x - px[i], ez = z - pz[i], d = ex * ex + ez * ez;
        if (d < bd) { bd = d; best = i; }
      }
    } else {
      // coarse pass every 4th sample, then the neighbourhood of the best one
      for (let i = 0; i < N; i += 4) {
        const ex = x - px[i], ez = z - pz[i], d = ex * ex + ez * ez;
        if (d < bd) { bd = d; best = i; }
      }
      const c = best;
      for (let i = Math.max(0, c - 6); i <= Math.min(N - 1, c + 6); i++) {
        const ex = x - px[i], ez = z - pz[i], d = ex * ex + ez * ez;
        if (d < bd) { bd = d; best = i; }
      }
    }
  }
  // refine on the segments touching the nearest sample
  const hasA = closed || best > 0, hasB = closed || best < N - 1;
  let dA = Infinity, dB = Infinity, uA = 0, uB = 0, pA = 0, pB = 0;
  if (hasA) {
    const i0 = best === 0 ? N - 1 : best - 1;
    const ax = px[i0], az = pz[i0], sx = px[best] - ax, sz = pz[best] - az;
    pA = ((x - ax) * sx + (z - az) * sz) / (sx * sx + sz * sz);
    uA = pA < 0 ? 0 : pA > 1 ? 1 : pA;
    const qx = ax + sx * uA - x, qz = az + sz * uA - z;
    dA = qx * qx + qz * qz;
  }
  if (hasB) {
    const i2 = best === N - 1 ? 0 : best + 1;
    const ax = px[best], az = pz[best], sx = px[i2] - ax, sz = pz[i2] - az;
    pB = ((x - ax) * sx + (z - az) * sz) / (sx * sx + sz * sz);
    uB = pB < 0 ? 0 : pB > 1 ? 1 : pB;
    const qx = ax + sx * uB - x, qz = az + sz * uB - z;
    dB = qx * qx + qz * qz;
  }
  let j, k, u, p;
  if (dA < dB) { j = best === 0 ? N - 1 : best - 1; k = best; u = uA; p = pA; } else { j = best; k = best === N - 1 ? 0 : best + 1; u = uB; p = pB; }
  const w = 1 - u;
  const cx = px[j] * w + px[k] * u, cz = pz[j] * w + pz[k] * u;
  let Rx = line.rx[j] * w + line.rx[k] * u, Rz = line.rz[j] * w + line.rz[k] * u;
  const rl = Math.hypot(Rx, Rz) || 1;
  Rx /= rl; Rz /= rl;
  r.idx = j + u;
  r.lateral = (x - cx) * Rx + (z - cz) * Rz;
  r.y = line.py[j] * w + line.py[k] * u;
  r.hw = line.hw[j] * w + line.hw[k] * u;
  r.rx = Rx; r.rz = Rz;
  r.d2 = Math.min(dA, dB);
  r.beyond = !closed && ((j === 0 && p < -1e-6) || (k === N - 1 && p > 1 + 1e-6));
  return true;
}

/** sample(t, out, branch): point of the main loop at t, or of branch `branch` when t lies in its range. */
function makeSample(main, branches) {
  return function sample(t, out, branch) {
    t = t - Math.floor(t);
    const o = out || { pos: new THREE.Vector3(), tangent: new THREE.Vector3(), right: new THREE.Vector3(), halfWidth: 0 };
    let line = main, i, j, a;
    const B = typeof branch === 'number' && branch >= 0 ? branches[branch] : null;
    if (B && t >= B.t0 && t <= B.t1) {
      line = B;
      const f = branchIndex(B, t);
      i = Math.min(B.N - 2, Math.floor(f)); a = f - i; j = i + 1;
    } else {
      const N = main.N, f = t * N;
      i = Math.floor(f);
      if (i >= N) i = N - 1;
      a = f - i; j = (i + 1) % N;
    }
    const { px, py, pz, hw, tx, ty, tz, rx, rz } = line;
    const b = 1 - a;
    o.pos.set(px[i] * b + px[j] * a, py[i] * b + py[j] * a, pz[i] * b + pz[j] * a);
    o.tangent.set(tx[i] * b + tx[j] * a, ty[i] * b + ty[j] * a, tz[i] * b + tz[j] * a).normalize();
    o.right.set(rx[i] * b + rx[j] * a, 0, rz[i] * b + rz[j] * a).normalize();
    o.halfWidth = hw[i] * b + hw[j] * a;
    o.branch = line === main ? -1 : B.index;
    return o;
  };
}

/**
 * project(pos, hintT, out) -> { t, lateral, y, halfWidth, branch, rx, rz }: the nearest road under (x, z).
 * Where roads overlap (a fork / merge) the one the point is deepest inside wins, so the drivable area is
 * the union of all roads and a car outside every road is pushed back into the nearest one.
 */
function makeProject(main, branches) {
  const N = main.N, WIN = MAIN_WIN(main), farSq = (main.maxHW * 2 + 15) ** 2;
  const rm = {}, rb = {}, keep = {};
  for (const B of branches) B.margin = 6 / main.L;
  return function project(pos, hintT, out) {
    const x = pos.x, z = pos.z;
    const hinted = hintT !== undefined && hintT !== null && hintT === hintT;
    const ht = hinted ? hintT - Math.floor(hintT) : 0;
    let bb = -1, be = Infinity;
    for (let k = 0; k < branches.length; k++) {
      const B = branches[k];
      if (hinted && (ht < B.t0 - B.margin || ht > B.t1 + B.margin)) continue;
      nearestOnLine(B, x, z, -1, 0, 0, true, rb);
      if (rb.beyond || rb.d2 > (B.maxHW + 25) ** 2) continue;
      const e = Math.abs(rb.lateral) - rb.hw;
      if (e < be) { be = e; bb = k; Object.assign(keep, rb); }
    }
    // the main loop: a lost hint falls back to a global search, unless the point is clearly on a branch
    const okMain = nearestOnLine(main, x, z, hinted ? ht * N : -1, WIN, farSq, !(bb >= 0 && be < 2), rm);
    const o = out || {};
    if (bb >= 0 && (!okMain || be < Math.abs(rm.lateral) - rm.hw)) {
      const B = branches[bb];
      o.t = branchT(B, keep.idx);
      // (still over the main road's surface: that one is drawn on top, so its height is the ground here)
      o.lateral = keep.lateral; o.y = okMain && Math.abs(rm.lateral) < rm.hw ? rm.y : keep.y; o.halfWidth = keep.hw;
      o.branch = bb; o.rx = keep.rx; o.rz = keep.rz;
      return o;
    }
    let t = rm.idx / N;
    if (t >= 1) t -= 1;
    o.t = t;
    o.lateral = rm.lateral; o.y = rm.y; o.halfWidth = rm.hw;
    o.branch = -1; o.rx = rm.rx; o.rz = rm.rz;
    return o;
  };
}

/** |lateral| - halfWidth of (x, z) against one line (negative = on that road), Infinity past an open end. */
function bandExcess(line, x, z, r) {
  nearestOnLine(line, x, z, -1, 0, 0, true, r);
  if (r.beyond) return Infinity;
  return Math.abs(r.lateral) - r.hw;
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers along the centerline
// ---------------------------------------------------------------------------------------------

/** Indexed ribbon following samples [iFrom, iFrom+count]. latL/latR: (sampleIndex) => lateral offset. */
function ribbonGeo(line, iFrom, count, latL, latR, yOff, uRep, vRep) {
  const { N, px, py, pz, rx, rz } = line;
  const pos = new Float32Array((count + 1) * 6), uv = new Float32Array((count + 1) * 4);
  const idx = [];
  for (let r = 0; r <= count; r++) {
    const i = (((iFrom + r) % N) + N) % N;
    const a = latL(i), b = latR(i);
    pos.set([px[i] + rx[i] * a, py[i] + yOff, pz[i] + rz[i] * a, px[i] + rx[i] * b, py[i] + yOff, pz[i] + rz[i] * b], r * 6);
    const v = (r / count) * vRep;
    uv.set([0, v, uRep, v], r * 4);
    if (r < count) {
      const o = r * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------------------------
// Build context
// ---------------------------------------------------------------------------------------------

export class TrackContext {
  constructor(def) {
    this.def = def;
    this.line = buildCenterline(def);
    this.group = new THREE.Group();
    this.group.name = 'track:' + def.id;
    this.batch = new Batch();
    this.rng = makeRng(def.seed || 1234);
    this.footprints = []; // every decorative object: {name,x,z,r}
    this.solids = []; // big footprints, used to keep scattered props apart
    this.anims = []; // (dt, time) => void
    this.kickBatches = []; // [{ o, batch }] light obstacles drawn as their own movable props
    this.ramps = [];
    this.edge = { kerb: 0.9, wall: 0.6, ...(def.edge || {}) };
    this.edgeTotal = this.edge.kerb + this.edge.wall;
    this.branches = buildBranches(def);
    this.lines = [this.line, ...this.branches];
    this.sample = makeSample(this.line, this.branches);
    this.project = makeProject(this.line, this.branches);
    this._nr = {};
    this.mats = {
      matte: new THREE.MeshLambertMaterial({ vertexColors: true }),
      gloss: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.15 }),
      far: new THREE.MeshLambertMaterial({ vertexColors: true }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
      glowNoFog: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
    };
    this.flags = {
      matte: { cast: true, receive: true },
      gloss: { cast: true, receive: true },
      far: { cast: false, receive: false },
      glow: { cast: false, receive: false },
      glowNoFog: { cast: false, receive: false },
    };
    this.background = new THREE.Color(0x88bbee);
    this.fog = null;
    this.sun = null;
    this.sunDir = new THREE.Vector3(0.4, 1, 0.3).normalize();
    this._shadowRange = -1;
  }

  tex(w, h, draw, opts) {
    return canvasTex(w, h, draw, opts);
  }
  /** Register an extra batch bucket with its own material. */
  bucket(key, material, cast = true, receive = true) {
    this.mats[key] = material;
    this.flags[key] = { cast, receive };
  }
  add(obj) {
    this.group.add(obj);
    return obj;
  }
  onUpdate(fn) {
    this.anims.push(fn);
  }
  /**
   * Draw an obstacle's look with draw(batch) in world coordinates. Light ones (o.kick) get their own batch so the
   * builder can turn them into a movable prop; `ctx.batch` points at that batch while draw() runs, so prop helpers
   * that write to ctx.batch work unchanged.
   */
  drawObstacle(o, draw) {
    if (!o.kick) { draw(this.batch); return; }
    const main = this.batch;
    const b = (this.batch = new Batch());
    try { draw(b); } finally { this.batch = main; }
    this.kickBatches.push({ o, batch: b });
  }

  // ---- placement -------------------------------------------------------------------------
  /** Distance from (x,z) to the outer face of the track barrier (negative = inside the track band). */
  clearance(x, z) {
    let c = Infinity;
    for (const line of this.lines) {
      const { N, px, pz, hw } = line;
      let bd = Infinity, best = 0;
      for (let i = 0; i < N; i++) {
        const ex = x - px[i], ez = z - pz[i], d = ex * ex + ez * ez;
        if (d < bd) { bd = d; best = i; }
      }
      c = Math.min(c, Math.sqrt(bd) - hw[best] - this.edgeTotal);
    }
    return c;
  }
  /**
   * Is (x, z) on another road than line `li` (index into ctx.lines), grown by `grow`? Used to open the barriers
   * where roads meet, and to keep roadside furniture of one road off its neighbour.
   */
  onOtherRoad(li, x, z, grow = 0) {
    for (let k = 0; k < this.lines.length; k++) {
      if (k === li) continue;
      if (bandExcess(this.lines[k], x, z, this._nr) < grow) return true;
    }
    return false;
  }
  /** Record a decorative footprint (checked by the verifier). Returns true when it is clear of the road. */
  reserve(name, x, z, r = 0, solid = r >= 2.5) {
    const f = { name, x, z, r };
    this.footprints.push(f);
    if (solid) this.solids.push(f);
    return true;
  }
  /** Record a rotated rectangle footprint as a grid of points. */
  reserveBox(name, cx, cz, w, d, ry = 0, solid = true) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const nx = Math.max(1, Math.ceil(w / 3)), nz = Math.max(1, Math.ceil(d / 3));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
      const lx = (i / nx - 0.5) * w, lz = (j / nz - 0.5) * d;
      const f = { name, x: cx + lx * c + lz * s, z: cz - lx * s + lz * c, r: 0.2 };
      this.footprints.push(f);
    }
    if (solid) {
      // cover the rectangle with circles along its long axis
      const long = Math.max(w, d), short = Math.min(w, d), rr = short * 0.72;
      const k = Math.max(1, Math.ceil(long / short));
      for (let i = 0; i < k; i++) {
        const o = k === 1 ? 0 : (i / (k - 1) - 0.5) * (long - short);
        const lx = w >= d ? o : 0, lz = w >= d ? 0 : o;
        this.solids.push({ name, x: cx + lx * c + lz * s, z: cz - lx * s + lz * c, r: rr });
      }
    }
  }
  /** Is a disc free of the track band (and optionally of other solid props)? */
  free(x, z, r, avoidSolids = true, margin = 0.4) {
    if (this.clearance(x, z) < r + margin) return false;
    if (avoidSolids) {
      for (const s of this.solids) {
        const d = r + s.r;
        const ex = x - s.x, ez = z - s.z;
        if (ex * ex + ez * ez < d * d) return false;
      }
    }
    return true;
  }
  /** Hand-placed prop: returns the free spot nearest to the wanted position (spiral search) and reserves it. */
  spot(name, x, z, r, solid = true, avoidSolids = true) {
    let fx = x, fz = z;
    if (!this.free(x, z, r, avoidSolids, 1)) {
      search: for (let rad = 2; rad <= 120; rad += 2) {
        for (let k = 0; k < 20; k++) {
          const a = (k / 20) * TAU + rad;
          const qx = x + Math.cos(a) * rad, qz = z + Math.sin(a) * rad;
          if (this.free(qx, qz, r, avoidSolids, 1)) { fx = qx; fz = qz; break search; }
        }
      }
    }
    this.reserve(name, fx, fz, r, solid);
    return { x: fx, z: fz };
  }
  /** World position at track parameter t with a lateral offset (on branch `branch` when given). */
  at(t, lat = 0, branch = -1) {
    const s = this.sample(t, undefined, branch);
    return {
      x: s.pos.x + s.right.x * lat, y: s.pos.y, z: s.pos.z + s.right.z * lat,
      heading: Math.atan2(s.tangent.x, s.tangent.z), halfWidth: s.halfWidth,
      rx: s.right.x, rz: s.right.z, tx: s.tangent.x, tz: s.tangent.z,
    };
  }
  /** Position beside the track: `gap` units of air between the barrier and a prop of radius r. side = ±1. */
  beside(t, side, gap, r = 0) {
    const s = this.sample(t);
    const lat = side * (s.halfWidth + this.edgeTotal + gap + r);
    return { x: s.pos.x + s.right.x * lat, y: 0, z: s.pos.z + s.right.z * lat, heading: Math.atan2(s.tangent.x, s.tangent.z), roadY: s.pos.y };
  }
  /** Rejection-sample `count` free discs inside a rectangle; cb(x, z, r, index). */
  scatter(count, box, radius, cb, { avoidSolids = true, tries = 30, name = 'scatter', solid = false } = {}) {
    const rnd = this.rng;
    let placed = 0;
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < tries; k++) {
        const r = typeof radius === 'function' ? radius() : radius;
        const x = rnd.range(box[0], box[2]), z = rnd.range(box[1], box[3]);
        if (!this.free(x, z, r, avoidSolids)) continue;
        this.reserve(name, x, z, r, solid);
        cb(x, z, r, placed++);
        break;
      }
    }
    return placed;
  }
  /** Scatter beside the track within [gap0, gap1] of the barrier; cb(x, z, r, index, heading). */
  scatterBeside(count, gap0, gap1, radius, cb, { avoidSolids = true, name = 'trackside', solid = false, tRange = [0, 1] } = {}) {
    const rnd = this.rng;
    let placed = 0;
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 12; k++) {
        const r = typeof radius === 'function' ? radius() : radius;
        const p = this.beside(rnd.range(tRange[0], tRange[1]), rnd.sign(), rnd.range(gap0, gap1), r);
        if (!this.free(p.x, p.z, r, avoidSolids)) continue;
        this.reserve(name, p.x, p.z, r, solid);
        cb(p.x, p.z, r, placed++, p.heading);
        break;
      }
    }
    return placed;
  }

  // ---- lighting / atmosphere ---------------------------------------------------------------
  lights({ hemi, sun, ambient }) {
    if (hemi) this.add(new THREE.HemisphereLight(hemi[0], hemi[1], hemi[2]));
    if (ambient) this.add(new THREE.AmbientLight(ambient[0], ambient[1]));
    const L = this.line;
    const light = new THREE.DirectionalLight(sun.color, sun.intensity);
    this.sunDir.set(sun.dir[0], sun.dir[1], sun.dir[2]).normalize();
    light.castShadow = true;
    light.shadow.mapSize.set(2048, 2048);
    light.shadow.bias = -0.0005;
    this.add(light);
    this.add(light.target);
    this.sun = light;
    this.center = new THREE.Vector3(L.cx, 0, L.cz);
    this.followShadow(this.center, L.radius + 30);
  }
  /** Centre the shadow frustum on `target` covering ±range units. */
  followShadow(target, range = 70) {
    const sun = this.sun;
    if (!sun) return;
    sun.target.position.set(target.x, 0, target.z);
    sun.position.set(target.x, 0, target.z).addScaledVector(this.sunDir, 320);
    sun.target.updateMatrixWorld();
    if (range !== this._shadowRange) {
      this._shadowRange = range;
      const cam = sun.shadow.camera;
      cam.left = -range; cam.right = range; cam.top = range; cam.bottom = -range;
      cam.near = 10; cam.far = 320 + range * 2.2 + 120;
      cam.updateProjectionMatrix();
      sun.shadow.normalBias = Math.min(0.3, ((range * 2) / 2048) * 1.6);
    }
  }
  /** Gradient sky dome (world aligned). stops: [[height 0..1, hex], ...] from horizon (0) to zenith (1). */
  skyDome(stops, radius = 600) {
    const cols = stops.map(([p, c]) => [p, col(c)]);
    const tmp = new THREE.Color();
    const g = new THREE.SphereGeometry(radius, 32, 20);
    const pos = g.attributes.position;
    const arr = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const h = Math.max(0, Math.min(1, pos.getY(i) / radius));
      let k = 0;
      while (k < cols.length - 2 && h > cols[k + 1][0]) k++;
      const a = Math.max(0, Math.min(1, (h - cols[k][0]) / (cols[k + 1][0] - cols[k][0])));
      tmp.copy(cols[k][1]).lerp(cols[k + 1][1], a);
      arr.set([tmp.r, tmp.g, tmp.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    m.renderOrder = -10;
    m.name = 'sky';
    m.position.set(this.line.cx, -20, this.line.cz);
    return this.add(m);
  }
  /** Big textured ground plane at y = 0. */
  ground(texture, fallback, size, repeat, matOpts = {}) {
    if (texture) { texture.repeat.set(repeat, repeat); texture.anisotropy = 16; } // (sharp at grazing angles, no shimmer)
    const mat = new THREE.MeshStandardMaterial({ map: texture, color: texture ? 0xffffff : fallback, roughness: 0.95, metalness: 0, ...matOpts });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(this.line.cx, 0, this.line.cz);
    m.receiveShadow = true;
    m.name = 'ground';
    return this.add(m);
  }
}

// ---------------------------------------------------------------------------------------------
// Common track furniture
// ---------------------------------------------------------------------------------------------

const ROAD_LIFT = 0.02, BRANCH_LIFT = 0.012;

function buildRoad(ctx) {
  const { def, line } = ctx;
  const style = def.road.style;
  const tiles = Math.max(1, Math.round(line.L / 20));
  const arena = def.arena || null;
  const tex = arena ? ctx.tex(512, 512, arena.floor, { aniso: 16 }) : ctx.tex(512, 1024, TX.drawRoad(style, def.road), { aniso: 16 });
  // the road sits a little above the ground plane (2 cm; branches 1.2 cm) so the two never fight in the depth test
  const geo = ribbonGeo(line, 0, line.N, (i) => -line.hw[i], (i) => line.hw[i], ROAD_LIFT, 1, tiles);
  if (arena) {
    // an arena floor is one very wide ribbon round a small island: a texture laid along it would fan out from the
    // middle, so it is laid flat over the world instead
    const pos = geo.attributes.position, uv = geo.attributes.uv, k = 1 / (arena.tile || 18);
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) * k, pos.getZ(i) * k);
    uv.needsUpdate = true;
  }
  const mat = new THREE.MeshStandardMaterial({
    map: tex, color: tex ? 0xffffff : def.road.fallback, roughness: def.road.roughness ?? 0.9, metalness: def.road.metalness ?? 0,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  if (def.road.emissive && tex) {
    mat.emissiveMap = tex;
    mat.emissive = new THREE.Color(0xffffff);
    mat.emissiveIntensity = def.road.emissive;
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'road';
  ctx.add(mesh);

  // branch roads: drawn under the main road where the two overlap (the main road wins the depth test there)
  const mats = {};
  for (const B of ctx.branches) {
    const R = { ...def.road, ...(B.def.road || {}) };
    let bm = mats[R.style];
    if (!bm) {
      const btex = R.style === style ? tex : ctx.tex(512, 1024, TX.drawRoad(R.style, R), { aniso: 16 });
      bm = mats[R.style] = new THREE.MeshStandardMaterial({
        map: btex, color: btex ? 0xffffff : R.fallback ?? def.road.fallback, roughness: R.roughness ?? 0.9, metalness: R.metalness ?? 0,
      });
      if (R.emissive && btex) { bm.emissiveMap = btex; bm.emissive = new THREE.Color(0xffffff); bm.emissiveIntensity = R.emissive; }
    }
    const bgeo = ribbonGeo(B, 0, B.N - 1, (i) => -B.hw[i], (i) => B.hw[i], BRANCH_LIFT, 1, Math.max(1, Math.round(B.L / 20)));
    const bmesh = new THREE.Mesh(bgeo, bm);
    bmesh.receiveShadow = true;
    bmesh.name = 'road';
    ctx.add(bmesh);
  }

  if (arena) return; // no start line in an arena
  // start / finish checker
  const ck = ctx.tex(64, 64, TX.drawChecker(), { aniso: 4 });
  const hw0 = line.hw[0];
  const sGeo = ribbonGeo(line, -2, 4, (i) => -line.hw[i], (i) => line.hw[i], 0.045, Math.round((hw0 * 2) / (line.seg * 4)), 1);
  const sMat = new THREE.MeshLambertMaterial({ map: ck, color: ck ? 0xffffff : 0xdddddd, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const sMesh = new THREE.Mesh(sGeo, sMat);
  sMesh.receiveShadow = true;
  sMesh.name = 'startline';
  ctx.add(sMesh);
}

/**
 * Barrier edge of every road: true where line `li` keeps its kerb + wall on `side` at sample i, i.e. where that
 * edge is not on another road (forks and merges open the barrier between the two roads).
 */
function edgeOpen(ctx, li) {
  const line = ctx.lines[li], { N, px, pz, rx, rz, hw } = line;
  const k = ctx.edge.kerb * 0.5, et = ctx.edgeTotal;
  const out = { [-1]: new Uint8Array(N), [1]: new Uint8Array(N) };
  for (const side of [-1, 1]) {
    for (let i = 0; i < N; i++) {
      // kept only where the whole kerb + wall stands off every other road (where two roads part, the barriers
      // meet at an angle: a wall that pokes into the other road's lane is left out there)
      const l0 = side * (hw[i] + k), l1 = side * (hw[i] + et);
      out[side][i] = ctx.onOtherRoad(li, px[i] + rx[i] * l0, pz[i] + rz[i] * l0, k) || ctx.onOtherRoad(li, px[i] + rx[i] * l1, pz[i] + rz[i] * l1, 0.1) ? 0 : 1;
    }
  }
  return out;
}

function buildEdges(ctx) {
  const soup = new QuadSoup(), glow = new QuadSoup();
  ctx.edgeKeep = [];
  for (let li = 0; li < ctx.lines.length; li++) {
    const keep = ctx.lines.length > 1 ? edgeOpen(ctx, li) : null;
    ctx.edgeKeep.push(keep);
    edgesOf(ctx, ctx.lines[li], keep, soup, glow);
  }
  ctx.batch.add('matte', soup.toGeometry(), null);
  if (!glow.empty) ctx.batch.add('glow', glow.toGeometry(), null);
}

function edgesOf(ctx, line, keep, soup, glow) {
  const { def, edge } = ctx;
  const { N, L, px, py, pz, rx, rz, hw } = line;
  const W = def.wall;
  const palette = W.palette.map(col), topCols = (W.top || W.palette).map(col), skirt = col(W.skirt ?? W.palette[0]);
  const kerbCols = def.kerb.map(col);
  let nb = Math.max(2, Math.round(L / (W.block || 3.2)));
  if (nb % palette.length) nb += palette.length - (nb % palette.length);
  let nk = Math.max(2, Math.round(L / 2.4));
  if (nk % 2) nk++;
  const P = (i, lat, y) => [px[i] + rx[i] * lat, y, pz[i] + rz[i] * lat];
  const blockOf = (i) => Math.floor((i * nb) / N);
  const hOf = (b) => W.height * (W.crenellate && b % 2 ? 0.62 : 1);
  const segs = line.closed ? N : N - 1;
  for (const side of [-1, 1]) {
    const K = keep && keep[side];
    const drawn = (i) => !K || (K[i] && K[(i + 1) % N]);
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % N;
      if (!drawn(i)) continue;
      const b = blockOf(i), h = hOf(b);
      // end caps where the barrier opens for another road
      if (K) {
        const prev = line.closed || i > 0 ? drawn((i + N - 1) % N) : false;
        const next = line.closed || j < N - 1 ? drawn(j) : false;
        const c = palette[(b + (side > 0 ? 1 : 0)) % palette.length];
        const ki = side * (hw[i] + edge.kerb), oi = side * (hw[i] + edge.kerb + edge.wall);
        const kj = side * (hw[j] + edge.kerb), oj = side * (hw[j] + edge.kerb + edge.wall);
        const bi = py[i] > 0.35 ? -0.3 : py[i] - 0.05, bj = py[j] > 0.35 ? -0.3 : py[j] - 0.05;
        if (!prev) soup.quad(P(i, ki, bi), P(i, oi, bi), P(i, oi, py[i] + h), P(i, ki, py[i] + h), -line.tx[i], 0, -line.tz[i], c);
        if (!next) soup.quad(P(j, kj, bj), P(j, oj, bj), P(j, oj, py[j] + h), P(j, kj, py[j] + h), line.tx[j], 0, line.tz[j], c);
      }
      const c = palette[(b + (side > 0 ? 1 : 0)) % palette.length], ct = topCols[(b + (side > 0 ? 1 : 0)) % topCols.length];
      const li = side * hw[i], lj = side * hw[j];
      const ki = side * (hw[i] + edge.kerb), kj = side * (hw[j] + edge.kerb);
      const oi = side * (hw[i] + edge.kerb + edge.wall), oj = side * (hw[j] + edge.kerb + edge.wall);
      const nxr = rx[i] * side, nzr = rz[i] * side;
      // kerb
      const kc = kerbCols[Math.floor((i * nk) / N) % kerbCols.length];
      soup.quad(P(i, li, py[i] + 0.012), P(j, lj, py[j] + 0.012), P(j, kj, py[j] + 0.09), P(i, ki, py[i] + 0.09), 0, 1, 0, kc);
      // wall: inner face, top, outer face
      soup.quad(P(i, ki, py[i] - 0.05), P(j, kj, py[j] - 0.05), P(j, kj, py[j] + h), P(i, ki, py[i] + h), -nxr, 0, -nzr, c);
      (W.glowTop ? glow : soup).quad(P(i, ki, py[i] + h), P(j, kj, py[j] + h), P(j, oj, py[j] + h), P(i, oi, py[i] + h), 0, 1, 0, ct);
      const lowI = py[i] > 0.35 ? py[i] - 0.05 : -0.1, lowJ = py[j] > 0.35 ? py[j] - 0.05 : -0.1;
      soup.quad(P(i, oi, py[i] + h), P(j, oj, py[j] + h), P(j, oj, lowJ), P(i, oi, lowI), nxr, 0, nzr, c);
      if (py[i] > 0.35 || py[j] > 0.35) {
        soup.quad(P(i, oi, lowI), P(j, oj, lowJ), P(j, oj, -0.3), P(i, oi, -0.3), nxr, 0, nzr, skirt);
      }
      // end caps where block heights differ
      if (W.crenellate) {
        const bp = blockOf((i + N - 1) % N);
        if (bp !== b) {
          const hm = Math.max(h, hOf(bp));
          const a0 = P(i, ki, py[i]), a1 = P(i, oi, py[i]), a2 = P(i, oi, py[i] + hm), a3 = P(i, ki, py[i] + hm);
          soup.quad(a0, a1, a2, a3, line.tx[i], 0, line.tz[i], c);
          soup.quad(a0, a1, a2, a3, -line.tx[i], 0, -line.tz[i], c);
        }
      }
    }
  }
}

function buildGantry(ctx) {
  const { def, line, edge, batch } = ctx;
  const G = def.gantry || {};
  const h0 = line.head[0], y0 = line.py[0], hw0 = line.hw[0];
  const lat = hw0 + edge.kerb + edge.wall + 0.9;
  const postC = G.post ?? 0x30343f, beamC = G.beam ?? 0xe23b2e;
  for (const s of [-1, 1]) {
    const x = line.px[0] + line.rx[0] * lat * s, z = line.pz[0] + line.rz[0] * lat * s;
    batch.cyl('matte', 0.45, 0.55, y0 + 8.2, x, 0, z, postC, 10);
    batch.box('matte', 1.6, 0.5, 1.6, x, 0, z, beamC, h0);
    ctx.reserve('gantry-post', x, z, 0.8, false);
  }
  batch.box('matte', lat * 2 + 1.4, 0.8, 0.9, line.px[0], y0 + 7.4, line.pz[0], beamC, h0);
  for (let k = -2; k <= 2; k++) {
    const x = line.px[0] + line.rx[0] * k * 1.6, z = line.pz[0] + line.rz[0] * k * 1.6;
    batch.sphere('glow', 0.38, x, y0 + 7.15, z, k % 2 ? 0xffe14a : 0x4dff7a);
  }
  const tex = ctx.tex(1024, 256, TX.drawBanner(def.name.toUpperCase(), G.bannerBg ?? '#1c2140', G.bannerFg ?? '#ffe14a', G.accent ?? '#ff4b3a'), { clamp: true });
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: tex ? 0xffffff : 0x1c2140 });
  const geo = new THREE.PlaneGeometry(hw0 * 2 + 1.5, (hw0 * 2 + 1.5) / 4.6);
  const bh = (hw0 * 2 + 1.5) / 4.6;
  for (const flip of [0, 1]) {
    const m = new THREE.Mesh(geo, mat);
    const off = flip ? 0.47 : -0.47;
    m.position.set(line.px[0] + line.tx[0] * off, y0 + 8.2 + bh / 2 - 0.1, line.pz[0] + line.tz[0] * off);
    m.rotation.y = h0 + (flip ? 0 : Math.PI);
    m.name = 'banner';
    ctx.add(m);
  }
  batch.box('matte', hw0 * 2 + 1.9, bh + 0.3, 0.8, line.px[0], y0 + 8.05, line.pz[0], postC, h0);
}

function buildChevrons(ctx) {
  const { def, edge, batch } = ctx;
  const thr = def.chevronCurvature ?? 1 / 30;
  const C = def.chevron || {};
  const pos = [], uv = [], nor = [], idx = [];
  let count = 0;
  for (let li = 0; li < ctx.lines.length; li++) {
    const line = ctx.lines[li], keep = ctx.edgeKeep && ctx.edgeKeep[li];
    const { N, seg, px, py, pz, rx, rz, tx, tz, hw, curv } = line;
    const step = Math.max(1, Math.round(6.5 / seg)), ahead = Math.round(3 / seg), near = Math.round(4 / seg);
    for (let i = 0; i < N; i += step) {
      // look slightly ahead so boards start before the turn-in point
      const k = curv[line.closed ? (i + ahead) % N : Math.min(N - 1, i + ahead)];
      if (Math.abs(k) < thr || count >= 90) continue;
      const side = k > 0 ? 1 : -1;
      // not where the barrier opens for another road, nor standing on one
      if (keep) {
        let open = false;
        for (let q = -near; q <= near && !open; q++) {
          const a = line.closed ? (i + q + N) % N : i + q;
          if (a >= 0 && a < N && !keep[side][a]) open = true;
        }
        if (open) continue;
      }
      const lat = side * (hw[i] + edge.kerb + edge.wall + 0.55);
      const cx = px[i] + rx[i] * lat, cz = pz[i] + rz[i] * lat;
      const fl = Math.hypot(tx[i], tz[i]), fx = tx[i] / fl, fz = tz[i] / fl;
      const hl = 1.75;
      if (keep && (ctx.onOtherRoad(li, cx + fx * hl, cz + fz * hl, ctx.edgeTotal + 0.6) || ctx.onOtherRoad(li, cx - fx * hl, cz - fz * hl, ctx.edgeTotal + 0.6))) continue;
      const yb = py[i] + def.wall.height + 0.35, hh = 1.7;
      const o = pos.length / 3;
      pos.push(cx - fx * hl, yb, cz - fz * hl, cx + fx * hl, yb, cz + fz * hl, cx + fx * hl, yb + hh, cz + fz * hl, cx - fx * hl, yb + hh, cz - fz * hl);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      for (let q = 0; q < 4; q++) nor.push(-rx[i] * side, 0, -rz[i] * side);
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
      batch.box('matte', 0.25, yb - 0.1, 0.25, cx + rx[i] * side * 0.14, 0, cz + rz[i] * side * 0.14, 0x3a3f4d);
      ctx.reserve('chevron', cx, cz, 0.3, false);
      count++;
    }
  }
  if (!count) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  const tex = ctx.tex(256, 128, TX.drawChevron(C.bg ?? '#ffd21f', C.fg ?? '#1b1b22'), { clamp: true, aniso: 4 });
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, color: tex ? 0xffffff : 0xffd21f, side: THREE.DoubleSide }));
  m.name = 'chevrons';
  ctx.add(m);
}

/** Sample index + main-loop t of a spot `u` (0..1 of its length) along branch B, kept clear of its ends. */
function branchSpot(B, u, lat = 0) {
  if (!(u > 0 && u < 1)) throw new Error(`branch '${B.name}': spot at u=${u} must lie inside the branch`);
  const i = Math.min(B.N - 6, Math.max(5, Math.round(u * (B.N - 1))));
  return { L: B, i, lat, t: B.tb[i] };
}

function buildBoostPads(ctx) {
  const { def, line } = ctx;
  const pads = [], geos = [];
  // every ramp gets a speed strip in its lane a little before it (unless the ramp says pad: false)
  const tmp = new THREE.Vector3();
  const rampPads = ctx.ramps.filter((r) => r.pad).map((r) => {
    if (!r.yaw) return { t: r.t - r.padGap / line.L, lat: r.lat };
    const p = ctx.project(tmp.set(r.x - r.fx * r.padGap, 0, r.z - r.fz * r.padGap), r.t); // on the ramp's own axis
    return { t: p.t, lat: p.lateral };
  });
  const list = (def.boostAt || []).concat(rampPads).map((b) => {
    const i = ((Math.round(b.t * line.N) % line.N) + line.N) % line.N;
    return { L: line, i, lat: b.lat || 0, t: i / line.N };
  });
  for (const B of ctx.branches) for (const b of B.def.boostAt || []) list.push(branchSpot(B, b.u, b.lat || 0));
  for (const { L, i, lat, t } of list) {
    const h = Math.max(2, Math.round(3 / L.seg));
    geos.push(ribbonGeo(L, i - h, h * 2, () => lat - 2.3, () => lat + 2.3, 0.05, 1, 2));
    pads.push({
      x: L.px[i] + L.rx[i] * lat, z: L.pz[i] + L.rz[i] * lat, radius: 2.7,
      heading: L.head[i], y: L.py[i], t, branch: L.index,
    });
  }
  if (geos.length) {
    // merge the small indexed ribbons by hand (same layout)
    const tex = ctx.tex(128, 256, TX.drawBoost(), { aniso: 4 });
    const mat = new THREE.MeshBasicMaterial({
      map: tex, color: tex ? 0xffffff : 0xffb020, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    for (const g of geos) {
      const m = new THREE.Mesh(g, mat);
      m.name = 'boostpad';
      m.renderOrder = 2;
      ctx.add(m);
    }
    ctx.onUpdate((dt, time) => {
      if (tex) tex.offset.y = -(time * 1.6) % 1;
      const p = 0.75 + 0.25 * Math.sin(time * 9);
      mat.color.setRGB(p, p, p);
    });
  }
  return pads;
}

// ---------------------------------------------------------------------------------------------
// Jump ramps: rigid bodies standing on the road, low edge first. In ramp space u runs along the ramp's heading
// from the low front edge (0) to the far end (len), v across it (+ = left). The surface follows a piecewise
// linear height profile [[u, h], ...] above the road; the sides and (when hEnd > 0) the back are solid.
//   kicker: a plain wedge                       mega: long, high, steeper toward the lip
//   table:  up-slope, flat top, down-slope (hEnd = 0: nothing to fall off, safe at any speed)
// Cars use rampContact() via track.rampContact.
// ---------------------------------------------------------------------------------------------

/** Flight model of the cars (src/cars/car.js: GRAVITY, RAMP_LIFT, RAMP_POP, TAKEOFF_KEEP) + reference speeds. */
export const FLIGHT = { gravity: 30, lift: 1.05, pop: 2.0, crestKeep: 0.8, vPlain: 31, vBoost: 44, vCheck: 46 };

export const RAMP_TYPES = {
  kicker: { w: 5, len: 7, h: 1.7 },
  mega: { w: 5.5, len: 14, h: 2.6 },
  table: { w: 5.5, len: 22, h: 1.5 },
};

function rampProfile(type, len, h) {
  if (type === 'mega') {
    const K = 8, p = [];
    for (let k = 0; k <= K; k++) { const x = k / K; p.push([x * len, h * (0.3 * x + 0.7 * x * x)]); }
    return p;
  }
  if (type === 'table') { const a = len * 0.32, b = len * 0.36; return [[0, 0], [a, h], [a + b, h], [len, 0]]; }
  return [[0, 0], [len, h]];
}

/**
 * Ballistic estimate of a jump at speed v along the ramp (flat road): where the car leaves (u0, h0), its
 * vertical speed, air time, apex (apexU, apexH) and landing point (land), all in ramp space.
 */
export function rampFlight(r, v, out = {}) {
  const g = FLIGHT.gravity;
  let u0, h0, vy;
  if (r.hEnd > 0.3) { u0 = r.len; h0 = r.hEnd; vy = v * r.exitSlope * FLIGHT.lift + FLIGHT.pop; }
  else { u0 = r.crestU; h0 = r.h; vy = v * r.crestSlope * FLIGHT.crestKeep; } // rolls off the crest of the up-slope
  const T = (vy + Math.sqrt(vy * vy + 2 * g * h0)) / g;
  out.u0 = u0; out.h0 = h0; out.vy = vy; out.time = T;
  out.apexU = u0 + (v * vy) / g; out.apexH = h0 + (vy * vy) / (2 * g);
  out.land = u0 + v * T; out.dist = v * T;
  return out;
}

/** First ramp whose footprint, grown by `pad`, contains (x, z): fills `out` and returns it, else null. */
export function rampContact(ramps, x, z, pad = 0, out = {}) {
  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    const dx = x - r.x, dz = z - r.z;
    const u = dx * r.fx + dz * r.fz;
    if (u < -pad || u > r.len + pad) continue;
    const v = dx * r.lx + dz * r.lz;
    if (v < -r.hw - pad || v > r.hw + pad) continue;
    const uc = u < 0 ? 0 : u > r.len ? r.len : u;
    out.index = i; out.ramp = r; out.u = u; out.v = v;
    const P = r.profile;
    if (P.length === 2) {                              // wedge
      out.h = (r.h * uc) / r.len;
      out.slope = r.h / r.len;
    } else {                                           // surface height above the road at (clamped) u
      let k = 1;
      while (k < P.length - 1 && uc > P[k][0]) k++;
      const a = P[k - 1], b = P[k], s = (b[1] - a[1]) / (b[0] - a[0]);
      out.h = a[1] + s * (uc - a[0]);
      out.slope = s;
    }
    out.inside = u >= 0 && u <= r.len && v >= -r.hw && v <= r.hw;
    return out;
  }
  return null;
}

const RAMP_LOOKS = {
  mega: { top: [0x7a3ff2, 0xffffff], side: 0x241a4d, lip: 0xffd21f },
  table: { top: [0x35b56a, 0xfff6dc], side: 0x1f6f8c, lip: 0xffffff },
  shortcut: { top: [0xff2bd0, 0x1b1b22], side: 0xffd21f, lip: 0xffffff },
};

function buildRamps(ctx) {
  const { def, line } = ctx;
  const { N, L, seg, head } = line;
  const tmp = new THREE.Vector3(), pr = {};
  const wrapA = (d) => { while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; };
  for (const d of def.rampAt || []) {
    const type = d.type || 'kicker';
    const T = RAMP_TYPES[type];
    if (!T) throw new Error(`track ${def.id}: unknown ramp type '${type}'`);
    const i = ((Math.round(d.t * N) % N) + N) % N;
    const lat = d.lat || 0, yaw = d.yaw || 0, heading = head[i] + yaw;
    const fx = Math.sin(heading), fz = Math.cos(heading);
    const len = d.len || T.len, h = d.h || T.h;
    const profile = rampProfile(type, len, h);
    const n = profile.length, last = profile[n - 1], prev = profile[n - 2];
    const r = {
      x: line.px[i] + line.rx[i] * lat, z: line.pz[i] + line.rz[i] * lat, y: line.py[i],
      heading, fx, fz, lx: fz, lz: -fx,
      len, hw: (d.w || T.w) / 2, h,
      t: i / N, lat, pad: d.pad !== false, padGap: d.padGap || 16,
      type, profile, hEnd: last[1], exitSlope: (last[1] - prev[1]) / (last[0] - prev[0]),
      shortcut: !!d.shortcut, yaw,
      crestU: profile[1][0], crestSlope: (profile[1][1] - profile[0][1]) / (profile[1][0] - profile[0][0]),
      hoop: d.hoop !== undefined ? !!d.hoop : type !== 'table', crate: d.crate !== undefined ? !!d.crate : type !== 'table',
      colors: d.colors || null,
    };
    // ---- placement checks: the whole footprint on the road, and room for the boosted flight ----
    for (const [u, v] of [[0, -r.hw], [0, r.hw], [len, -r.hw], [len, r.hw]]) {
      const p = ctx.project(tmp.set(r.x + fx * u + r.lx * v, 0, r.z + fz * u + r.lz * v), r.t, pr);
      if (Math.abs(p.lateral) > p.halfWidth - 0.2) throw new Error(`track ${def.id}: ${type} ramp at t=${d.t} does not fit on the road (corner lateral ${p.lateral.toFixed(2)})`);
    }
    const fl = rampFlight(r, FLIGHT.vCheck);
    r.flight = fl.land;                                  // u of the boosted touchdown (estimate)
    if (r.shortcut) {
      // free flight across the infield: the boosted arc must come down on the road, roughly along it
      const fb = rampFlight(r, FLIGHT.vBoost);
      const p = ctx.project(tmp.set(r.x + fx * fb.land, 0, r.z + fz * fb.land), undefined, pr);
      const j = Math.round(p.t * N) % N;
      if (Math.abs(p.lateral) > p.halfWidth - 1.5) throw new Error(`track ${def.id}: shortcut ramp at t=${d.t} lands off the road (lateral ${p.lateral.toFixed(1)} of ${p.halfWidth.toFixed(1)})`);
      if (Math.abs(wrapA(head[j] - heading)) > 0.61) throw new Error(`track ${def.id}: shortcut ramp at t=${d.t} lands across the road (${(wrapA(head[j] - heading) * 57.3).toFixed(0)}°)`);
      r.landT = p.t;
    } else if (def.arena) {
      // an arena floor is open on every side: the ramp may point anywhere, as long as the flight lands on the floor
      for (const v of [FLIGHT.vCheck, FLIGHT.vBoost]) {
        const fb = rampFlight(r, v);
        const p = ctx.project(tmp.set(r.x + fx * fb.land, 0, r.z + fz * fb.land), undefined, pr);
        if (Math.abs(p.lateral) > p.halfWidth - 1.5) throw new Error(`arena ${def.id}: ramp at t=${d.t} lands off the floor (lateral ${p.lateral.toFixed(1)} of ${p.halfWidth.toFixed(1)})`);
      }
    } else {
      if (Math.abs(yaw) > 0.2) throw new Error(`track ${def.id}: ramp at t=${d.t}: only shortcut ramps may be yawed this much`);
      const steps = Math.ceil((fl.land + 4) / seg);
      for (let k = -Math.round(4 / seg); k <= steps; k++) {
        const bend = Math.abs(wrapA(head[(((i + k) % N) + N) % N] - head[i]));
        if (bend > 0.21) throw new Error(`track ${def.id}: ${type} ramp at t=${d.t} needs ${fl.land.toFixed(0)} units of straight road, but it bends ${(bend * 57.3).toFixed(0)}° after ${(k * seg).toFixed(0)}`);
      }
    }
    ctx.ramps.push(r);
  }
  if (!ctx.ramps.length) return;
  const base = { top: [0xffd21f, 0xe53a2f], side: 0x2b7de9, lip: 0xffffff, ...(def.ramp || {}) };
  const pos = [], colr = [];
  const tri = (a, b, c, k) => { pos.push(...a, ...b, ...c); for (let q = 0; q < 3; q++) colr.push(k.r, k.g, k.b); };
  const quad = (a, b, c, d, k) => { tri(a, b, c, k); tri(a, c, d, k); };
  for (const r of ctx.ramps) {
    const C = r.type === 'kicker' && !r.shortcut ? base : { ...RAMP_LOOKS[r.shortcut ? 'shortcut' : r.type], ...((def.rampLooks || {})[r.type] || {}), ...(r.colors || {}) };
    const top = C.top.map(col), side = col(C.side), lip = col(C.lip), dark = col(C.side).multiplyScalar(0.62);
    // world point at ramp (u, v), `up` above the road surface there (the ramp follows the road under it)
    const P = (u, v, up) => {
      const x = r.x + r.fx * u + r.lx * v, z = r.z + r.fz * u + r.lz * v;
      return [x, ctx.project(tmp.set(x, 0, z), r.t).y + up, z];
    };
    // slices along the ramp: every profile node, and at most ~0.9 units apart; stripes of ~len / 8
    const us = [], hs = [];
    for (let k = 0; k < r.profile.length - 1; k++) {
      const a = r.profile[k], b = r.profile[k + 1], m = Math.max(1, Math.ceil((b[0] - a[0]) / 0.9));
      for (let q = 0; q < m; q++) { us.push(a[0] + ((b[0] - a[0]) * q) / m); hs.push(a[1] + ((b[1] - a[1]) * q) / m); }
    }
    us.push(r.len); hs.push(r.hEnd);
    const S = Math.max(8, Math.round(r.len / 1.75));
    for (let k = 0; k < us.length - 1; k++) {
      const u0 = us[k], u1 = us[k + 1], h0 = hs[k] + 0.03, h1 = hs[k + 1] + 0.03;
      const stripe = Math.min(S - 1, Math.floor(((u0 + u1) / 2 / r.len) * S));
      const c = stripe === S - 1 && r.hEnd > 0.3 ? lip : top[stripe % top.length];
      // top (counter-clockwise seen from above: normal up)
      quad(P(u0, -r.hw, h0), P(u1, -r.hw, h1), P(u1, r.hw, h1), P(u0, r.hw, h0), c);
      // sides
      quad(P(u0, r.hw, -0.05), P(u0, r.hw, h0), P(u1, r.hw, h1), P(u1, r.hw, -0.05), side);
      quad(P(u0, -r.hw, -0.05), P(u1, -r.hw, -0.05), P(u1, -r.hw, h1), P(u0, -r.hw, h0), side);
    }
    // back face under the lip
    if (r.hEnd > 0.02) {
      const H = r.hEnd + 0.03;
      quad(P(r.len, -r.hw, -0.05), P(r.len, r.hw, -0.05), P(r.len, r.hw, H), P(r.len, -r.hw, H), dark);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colr), 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.05 }));
  m.castShadow = true;
  m.receiveShadow = true;
  m.name = 'ramp';
  ctx.add(m);
}

/**
 * Start grid: room for the largest field a race allows (12 cars), three abreast (left, right, centre) and staggered,
 * each slot a little behind the one before. Twelve cars fit in 20 units, short of the jump ramps some tracks put just
 * before the line.
 */
export const GRID_SLOTS = 12;
const GRID_LANES = [-1, 1, 0];
/** arena: the order the start spots round the ring are handed out in, so any number of cars is spread out */
const ARENA_ORDER = [0, 6, 3, 9, 1, 7, 4, 10, 2, 8, 5, 11];
function buildGrid(ctx) {
  const { line, sample } = ctx;
  const grid = [];
  if (ctx.def.arena) {
    // spread round the ring, every other car facing the other way round
    for (let i = 0; i < GRID_SLOTS; i++) {
      const k = ARENA_ORDER[i];
      const s = sample((k + 0.5) / GRID_SLOTS);
      const lat = (k % 2 ? 1 : -1) * s.halfWidth * 0.3;
      grid.push({
        pos: new THREE.Vector3(s.pos.x + s.right.x * lat, s.pos.y, s.pos.z + s.right.z * lat),
        heading: Math.atan2(s.tangent.x, s.tangent.z) + (k % 2 ? Math.PI : 0),
      });
    }
    return grid;
  }
  for (let i = 0; i < GRID_SLOTS; i++) {
    const back = 4.5 + i * 1.4;
    const s = sample(1 - back / line.L);
    const lat = GRID_LANES[i % 3] * s.halfWidth * 0.5;
    grid.push({
      pos: new THREE.Vector3(s.pos.x + s.right.x * lat, s.pos.y, s.pos.z + s.right.z * lat),
      heading: Math.atan2(s.tangent.x, s.tangent.z),
    });
  }
  return grid;
}

function buildPickups(ctx) {
  const out = [];
  for (const t of ctx.def.pickupAt || []) {
    const s = ctx.sample(t);
    for (const k of [-1, 0, 1]) {
      const lat = k * s.halfWidth * 0.52;
      out.push(new THREE.Vector3(s.pos.x + s.right.x * lat, s.pos.y, s.pos.z + s.right.z * lat));
    }
  }
  // branches: a row across the road at each `pickupAt` u
  for (const B of ctx.branches) {
    for (const u of B.def.pickupAt || []) {
      const { i } = branchSpot(B, u);
      for (const k of [-1, 0, 1]) {
        const lat = k * B.hw[i] * 0.52;
        /** @type {THREE.Vector3 & { branch?: number }} pickup spot on a branch */
        const v = new THREE.Vector3(B.px[i] + B.rx[i] * lat, B.py[i], B.pz[i] + B.rz[i] * lat);
        v.branch = B.index;
        out.push(v);
      }
    }
  }
  return out;
}

function buildObstacles(ctx) {
  const out = [];
  for (const o of ctx.def.obstaclesAt || []) {
    const p = ctx.at(o.t, o.lat);
    out.push({ x: p.x, z: p.z, radius: o.r, y: p.y, kind: o.kind, heading: p.heading, kick: !!KICK_KINDS[o.kind], branch: -1 });
  }
  for (const B of ctx.branches) {
    for (const o of B.def.obstaclesAt || []) {
      const { L, i, lat } = branchSpot(B, o.u, o.lat || 0);
      out.push({
        x: L.px[i] + L.rx[i] * lat, z: L.pz[i] + L.rz[i] * lat, radius: o.r, y: L.py[i], kind: o.kind,
        heading: L.head[i], kick: !!KICK_KINDS[o.kind], branch: B.index,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Kickable props: light obstacles (balls, cones, presents…) are not static colliders. Each becomes its own
// small group (origin at its centre of mass) that the race knocks about (src/race/kickables.js).
//   rest: centre height above the road when standing, height: total height (both x radius)
//   mass: car masses are 0.7-1.8 · bounce: restitution off the road · roll: rolls like a ball (else tumbles
//   and settles upright)
// ---------------------------------------------------------------------------------------------
export const KICK_KINDS = {
  ball: { rest: 1, height: 2, mass: 0.12, bounce: 0.72, roll: true },
  orange: { rest: 1, height: 2, mass: 0.16, bounce: 0.45, roll: true },
  snowball: { rest: 0.85, height: 1.7, mass: 0.22, bounce: 0.25, roll: true },
  cone: { rest: 1.0, height: 2.9, mass: 0.14, bounce: 0.35, roll: false },
  present: { rest: 0.75, height: 1.6, mass: 0.2, bounce: 0.4, roll: false },
  block: { rest: 0.75, height: 1.5, mass: 0.24, bounce: 0.4, roll: false },
  shell: { rest: 0.76, height: 1.6, mass: 0.12, bounce: 0.35, roll: false },
  wetfloor: { rest: 1.2, height: 2.9, mass: 0.18, bounce: 0.3, roll: false },
  crate: { rest: 0.72, height: 1.45, mass: 0.26, bounce: 0.35, roll: false },
  jar: { rest: 0.85, height: 2.2, mass: 0.14, bounce: 0.3, roll: false },
  cube: { rest: 0.72, height: 1.45, mass: 0.22, bounce: 0.45, roll: false },
  melon: { rest: 0.72, height: 1.45, mass: 0.2, bounce: 0.4, roll: false },
  orb: { rest: 1, height: 2, mass: 0.1, bounce: 0.8, roll: true },
  canister: { rest: 1.05, height: 2.1, mass: 0.16, bounce: 0.45, roll: false },
  pinecone: { rest: 0.9, height: 1.8, mass: 0.12, bounce: 0.35, roll: false },
  acorn: { rest: 0.8, height: 1.7, mass: 0.12, bounce: 0.5, roll: true },
};

function buildKickables(ctx) {
  const out = [];
  for (const { o, batch } of ctx.kickBatches) {
    const k = KICK_KINDS[o.kind];
    const meshes = batch.build(ctx.mats, ctx.flags);
    if (!meshes.length) continue;
    const rest = k.rest * o.radius;
    const group = new THREE.Group();
    group.name = 'kickable';
    for (const m of meshes) {
      m.geometry.translate(-o.x, -(o.y + rest), -o.z);
      m.geometry.computeBoundingSphere();
      m.name = 'kickable';
      group.add(m);
    }
    group.position.set(o.x, o.y + rest, o.z);
    ctx.add(group);
    out.push({
      kind: o.kind, mesh: group, x: o.x, y: o.y, z: o.z, radius: o.radius,
      rest, height: k.height * o.radius, mass: k.mass, bounce: k.bounce, roll: k.roll,
    });
  }
  ctx.kickBatches.length = 0;
  return out;
}

// ---------------------------------------------------------------------------------------------
// Hoops + air crates: a glowing ring at the apex of the BOOSTED flight of a ramp, an item crate at the apex
// of the plain one (track.pickupSpots entries with .air = true). Heights are where the car's centre passes.
// ---------------------------------------------------------------------------------------------
const CAR_CENTRE = 0.5;

function rampAirPoint(ctx, r, v, out) {
  const f = rampFlight(r, v);
  const tmp = new THREE.Vector3(r.x + r.fx * r.len, 0, r.z + r.fz * r.len);
  const yLip = ctx.project(tmp, r.t).y;                        // flights start from the road height at the lip
  out.set(r.x + r.fx * f.apexU, yLip + f.apexH + CAR_CENTRE, r.z + r.fz * f.apexU);
  return f;
}

function buildAirCrates(ctx, pickupSpots) {
  for (const r of ctx.ramps) {
    if (!r.crate || r.hEnd <= 0.3) continue;
    /** @type {THREE.Vector3 & { air?: boolean }} pickup spot in the air */
    const v = new THREE.Vector3();
    rampAirPoint(ctx, r, FLIGHT.vPlain, v);
    v.air = true;
    pickupSpots.push(v);
  }
}

function buildHoops(ctx) {
  const hoops = [], views = [];
  const list = ctx.ramps.filter((r) => r.hoop && r.hEnd > 0.3);
  if (!list.length) return { hoops, hit() {} };
  const H = { color: 0x35e0ff, flash: 0xffffff, ...(ctx.def.hoop || {}) };
  const tmp = new THREE.Vector3();
  for (const r of list) {
    const radius = r.type === 'mega' ? 2.6 : 2.3;
    rampAirPoint(ctx, r, FLIGHT.vBoost, tmp);
    const t = ctx.project(tmp).t;
    const hoop = { x: tmp.x, y: tmp.y, z: tmp.z, heading: r.heading, radius, t, ramp: ctx.ramps.indexOf(r) };
    const g = new THREE.Group();
    g.name = 'hoop';
    const ringMat = new THREE.MeshBasicMaterial({ color: r.shortcut ? 0xff5ad8 : H.color });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.25, 0.25, 8, 30), ringMat);
    const filmMat = new THREE.MeshBasicMaterial({ color: ringMat.color.getHex(), transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const film = new THREE.Mesh(new THREE.CircleGeometry(radius, 26), filmMat);
    ring.name = film.name = 'hoop';
    film.renderOrder = 3;
    g.add(ring, film);
    g.position.set(hoop.x, hoop.y, hoop.z);
    g.rotation.y = r.heading;
    ctx.add(g);
    hoops.push(hoop);
    views.push({ g, ring, ringMat, filmMat, base: ringMat.color.clone(), flash: new THREE.Color(H.flash), pop: 0, phase: hoops.length * 1.9 });
  }
  ctx.onUpdate((dt, time) => {
    for (const v of views) {
      if (v.pop > 0) v.pop = Math.max(0, v.pop - dt * 2.2);
      const k = v.pop * v.pop;
      v.g.scale.setScalar(1 + 0.035 * Math.sin(time * 4 + v.phase) + 0.45 * k);
      v.ring.rotation.z = time * 0.9 + v.phase;
      v.ringMat.color.copy(v.base).lerp(v.flash, k);
      v.filmMat.opacity = 0.14 + 0.05 * Math.sin(time * 6 + v.phase) + 0.6 * k;
    }
  });
  return { hoops, hit(i) { if (views[i]) views[i].pop = 1; } };
}

// ---------------------------------------------------------------------------------------------
// Surfaces: zones of the road with their own grip / drag, drawn as decals. def.surfacesAt:
//   [{ t0, t1, lat0, lat1, kind }]  (t0 -> t1 in racing direction, lateral range, + = `right`)
// grip multiplies lateral grip, drag cuts the top speed (1 - drag), bump (0..1) shakes the body, color = dust.
// ---------------------------------------------------------------------------------------------
export const SURFACES = {
  sand: { grip: 0.75, drag: 0.22, bump: 0.5, color: 0xe6c88c },
  ice: { grip: 0.38, drag: 0, bump: 0, color: 0xdff1ff },
  mud: { grip: 0.62, drag: 0.3, bump: 0.7, color: 0x6b4a2b },
  carpet: { grip: 1.15, drag: 0.15, bump: 0.25, color: 0xc86a8a },
  spill: { grip: 0.5, drag: 0.04, bump: 0, color: 0xf4f1e6 },
  snow: { grip: 0.7, drag: 0.18, bump: 0.35, color: 0xffffff },
  grass: { grip: 0.8, drag: 0.16, bump: 0.6, color: 0x5fae3c },
};
const SURFACE_LOOK = {
  sand: { roughness: 1, opacity: 0.96 }, ice: { roughness: 0.08, metalness: 0.25, opacity: 0.8 },
  mud: { roughness: 0.55, opacity: 0.96 }, carpet: { roughness: 1, opacity: 1 },
  spill: { roughness: 0.05, metalness: 0.1, opacity: 0.82 }, snow: { roughness: 0.9, opacity: 0.95 },
  grass: { roughness: 1, opacity: 0.95 },
};

function buildSurfaces(ctx) {
  const { def, line } = ctx;
  const zones = [];
  const mats = {};
  const list = (def.surfacesAt || []).map((d) => ({ d, L: line }));
  for (const B of ctx.branches) for (const d of B.def.surfacesAt || []) list.push({ d, L: B });
  for (const { d, L: ln } of list) {
    const K = SURFACES[d.kind];
    if (!K) throw new Error(`track ${def.id}: unknown surface '${d.kind}'`);
    const { N, seg, hw } = ln;
    let t0, span, i0, count, length;
    if (ln.closed) {
      t0 = d.t0 - Math.floor(d.t0);
      span = d.t1 - d.t0;
      span -= Math.floor(span);
      i0 = Math.round(t0 * N); count = Math.max(2, Math.round(span * N)); length = span * ln.L;
    } else {
      // on a branch: u0 -> u1 along it (0..1 of its length)
      if (!(d.u0 > 0 && d.u1 < 1 && d.u1 > d.u0)) throw new Error(`track ${def.id}: branch surface '${d.name || d.kind}' needs 0 < u0 < u1 < 1`);
      i0 = Math.round(d.u0 * (N - 1)); count = Math.max(2, Math.round((d.u1 - d.u0) * (N - 1)));
      t0 = ln.tb[i0]; span = ln.tb[Math.min(N - 1, i0 + count)] - t0; length = count * seg;
    }
    const hwMin = hw[i0 % N];
    const lat0 = Math.max(-hwMin, d.lat0 ?? -hwMin), lat1 = Math.min(hwMin, d.lat1 ?? hwMin);
    // a zone that reaches the kerb also covers the strip a car can still reach beyond the white line
    const z = {
      kind: d.kind, ...K, color: d.color ?? K.color, name: d.name || d.kind,
      t0, t1: (t0 + span) % 1, span, lat0, lat1,
      latMin: lat0 <= -hwMin + 0.01 ? -1e9 : lat0, latMax: lat1 >= hwMin - 0.01 ? 1e9 : lat1,
      length, width: lat1 - lat0, branch: ln.index,
    };
    zones.push(z);
    // decal: rounded ends, slightly wobbly edges
    const ends = Math.min(3, (count * seg) / 3), tint = col(d.tint ?? z.color);
    const edge = (i, side) => {
      const k = (((i - i0) % N) + N) % N, dEnd = Math.min(k, count - k) * seg;
      const f = dEnd >= ends ? 1 : Math.sqrt(Math.max(0, 1 - (1 - dEnd / ends) ** 2));
      const mid = (lat0 + lat1) / 2, half = ((lat1 - lat0) / 2) * (0.25 + 0.75 * f);
      const atKerb = side < 0 ? lat0 <= -hwMin + 0.01 : lat1 >= hwMin - 0.01;
      const wob = atKerb ? 0 : 0.28 * Math.sin(k * 0.9 + side * 1.3) + 0.16 * Math.sin(k * 2.3 + side);
      return atKerb ? side * hw[i] : mid + side * (half + wob * f);
    };
    const geo = ribbonGeo(ln, i0, count, (i) => edge(i, -1), (i) => edge(i, 1), 0.034, 1, Math.max(1, Math.round((count * seg) / Math.max(2, lat1 - lat0))));
    let mat = mats[d.kind];
    if (!mat) {
      const tex = ctx.tex(128, 128, TX.drawSurface(d.kind), { aniso: 4 });
      const look = SURFACE_LOOK[d.kind];
      mat = mats[d.kind] = new THREE.MeshStandardMaterial({
        map: tex, color: tex ? 0xffffff : tint, roughness: look.roughness, metalness: look.metalness || 0,
        transparent: look.opacity < 1, opacity: look.opacity, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
    }
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    m.renderOrder = 1;
    m.name = 'surface';
    ctx.add(m);
  }
  const n = zones.length;
  /** zone under track parameter t (0..1) and lateral offset on road `branch` (-1 / omitted: main), or null. Allocation free. */
  const surfaceAt = (t, lateral, branch) => {
    const b = typeof branch === 'number' && branch >= 0 ? branch : -1;
    for (let i = 0; i < n; i++) {
      const z = zones[i];
      if (z.branch !== b || lateral < z.latMin || lateral > z.latMax) continue;
      let d = t - z.t0;
      if (d < 0) d += 1;
      if (d <= z.span) return z;
    }
    return null;
  };
  return { zones, surfaceAt };
}

// ---------------------------------------------------------------------------------------------
// Moving hazards. def.hazardsAt: [{ kind, name, mode: 'bump' | 'spin', radius, t, path, draw(batch, h), ... }]
//   path 'cross': parks beside the road, crosses it at `speed`, parks on the other side for `wait` s, comes back
//   path 'sweep': stays on the road, patrols from kerb to kerb with a rest of `wait` s at each
//   path 'orbit': circles on the road (centre lateral `lat`, radius `orbit`, one lap in `period` s)
// Everything is a pure function of the hazard clock (track.setHazardTime): the same time gives the same world.
// ---------------------------------------------------------------------------------------------
const HAZARD_WARN = 1.2;

function buildHazards(ctx) {
  const { def, line } = ctx;
  const list = def.hazardsAt || [];
  const hazards = [], views = [];
  const s = { pos: new THREE.Vector3(), tangent: new THREE.Vector3(), right: new THREE.Vector3(), halfWidth: 0 };
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x401010 });
  const lampGeo = new THREE.SphereGeometry(0.42, 10, 8);
  for (const d of list) {
    const radius = d.radius || 1.4, path = d.path || 'cross';
    ctx.sample(d.t, s);
    const hw = s.halfWidth, edge = hw + 1.3;               // the cars' reach: main.js lets them onto the kerb strip
    const h = {
      kind: d.kind, name: d.name || d.kind, x: 0, y: 0, z: 0, radius, vx: 0, vz: 0,
      mode: d.mode === 'spin' ? 'spin' : 'bump', active: false, warn: false,
      t: d.t - Math.floor(d.t), path, period: 0, lateral: 0, heading: 0,
    };
    const v = { h, d, hw, edge, group: null, ring: null, ringMat: null, strip: null, lamps: [] };
    if (path === 'cross') {
      v.D = hw + ctx.edgeTotal + radius + (d.park ?? 1.2);    // parking spot: clear of the barrier
      v.speed = d.speed || 9; v.wait = d.wait ?? 4; v.Tc = (2 * v.D) / v.speed;
      h.period = 2 * (v.wait + v.Tc);
      for (const side of [-1, 1]) {
        const px = s.pos.x + s.right.x * side * v.D, pz = s.pos.z + s.right.z * side * v.D;
        if (ctx.onOtherRoad(0, px, pz, radius + ctx.edgeTotal + 1)) throw new Error(`track ${def.id}: hazard '${d.kind}' parks on a branch road`);
        ctx.reserve('hazard-park', px, pz, radius + 0.8, true);
        // warning lamp on a post, just up the road from the crossing
        const la = side * (hw + ctx.edgeTotal + 0.55), back = radius + 1.4;
        const lx = s.pos.x + s.right.x * la - s.tangent.x * back, lz = s.pos.z + s.right.z * la - s.tangent.z * back;
        ctx.batch.cyl('matte', 0.16, 0.2, 3.3 + Math.max(0, s.pos.y), lx, 0, lz, 0x30343f, 8);
        ctx.batch.box('matte', 0.9, 0.9, 0.5, lx, s.pos.y + 2.9, lz, 0x1b1b22, Math.atan2(s.tangent.x, s.tangent.z));
        ctx.reserve('hazard-lamp', lx, lz, 0.4, false);
        const lamp = new THREE.Mesh(lampGeo, lampMat);
        lamp.position.set(lx - s.tangent.x * 0.3, s.pos.y + 3.35, lz - s.tangent.z * 0.3);
        lamp.name = 'hazard-fx';
        ctx.add(lamp);
        v.lamps.push(lamp);
      }
      // hatched strip across the road where it crosses
      const i0 = Math.round(h.t * line.N), half = Math.max(2, Math.round((radius + 0.9) / line.seg));
      const tex = ctx.tex(128, 128, TX.drawHazardStripes(d.stripe || '#ffd21f'), { aniso: 4 });
      v.stripMat = new THREE.MeshBasicMaterial({
        map: tex, color: tex ? 0xffffff : 0xffd21f, transparent: true, opacity: 0.4, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      });
      v.strip = new THREE.Mesh(ribbonGeo(line, i0 - half, half * 2, (i) => -line.hw[i], (i) => line.hw[i], 0.04, Math.round(hw / (radius + 0.9)), 1), v.stripMat);
      v.strip.name = 'hazard-fx';
      v.strip.renderOrder = 2;
      ctx.add(v.strip);
    } else if (path === 'sweep') {
      v.A = hw - radius - (d.margin ?? 0.2);                  // rests tucked against the kerb
      v.speed = d.speed || 5; v.wait = d.wait ?? 2.5; v.Tc = (2 * v.A) / v.speed;
      h.period = 2 * (v.wait + v.Tc);
    } else if (path === 'orbit') {
      v.R = d.orbit || 3.5; v.lat = d.lat || 0;
      h.period = d.period || 6;
      if (Math.abs(v.lat) + v.R + radius > hw) throw new Error(`track ${def.id}: hazard '${h.kind}' orbits off the road`);
    } else throw new Error(`track ${def.id}: unknown hazard path '${path}'`);
    v.offset = d.phase || 0;
    // the body: drawn by the track around the origin, facing +Z, standing on y = 0
    const b = new Batch();
    d.draw(b, h);
    const g = new THREE.Group();
    g.name = 'hazard';
    v.body = new THREE.Group();
    for (const m of b.build(ctx.mats, ctx.flags)) { m.name = 'hazard'; m.geometry.computeBoundingSphere(); v.body.add(m); }
    g.add(v.body);
    ctx.add(g);
    v.group = g;
    // glow ring on the ground under it (the telegraph that travels with the hazard)
    v.ringMat = new THREE.MeshBasicMaterial({ color: d.glow ?? 0xff5a3c, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    v.ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.95, radius * 1.3, 26).rotateX(-Math.PI / 2), v.ringMat);
    v.ring.position.y = 0.09;
    v.ring.renderOrder = 3;
    v.ring.name = 'hazard-fx';
    g.add(v.ring);
    hazards.push(h);
    views.push(v);
  }

  let enabled = true, clock = 0;
  const wallH = def.wall.height;
  const place = (v, time) => {
    const h = v.h, d = v.d;
    let tau = (time + v.offset) % h.period;
    if (tau < 0) tau += h.period;
    let lat = 0, along = 0, dLat = 0, dAlong = 0, warn = false, tele = false, active = true, lift = 0, climb = 1;
    if (h.path === 'orbit') {
      const a = (tau / h.period) * TAU, w = TAU / h.period;
      lat = v.lat + v.R * Math.cos(a); along = v.R * Math.sin(a);
      dLat = -v.R * w * Math.sin(a); dAlong = v.R * w * Math.cos(a);
    } else {
      // half cycle: rest at one side, then travel to the other
      const A = h.path === 'cross' ? v.D : v.A, halfP = v.wait + v.Tc;
      const second = tau >= halfP, u = second ? tau - halfP : tau, dir = second ? -1 : 1;
      if (u < v.wait) { lat = -dir * A; }
      else { lat = -dir * A + dir * v.speed * (u - v.wait); dLat = dir * v.speed; }
      if (h.path === 'cross') {
        const reach = v.edge + h.radius;                       // overlaps the cars' part of the road inside this
        active = dLat !== 0 && Math.abs(lat) < reach;
        const tIn = v.wait + (A - reach) / v.speed;            // moment it enters the road
        warn = tele = -dir * lat >= reach && u > tIn - HAZARD_WARN;   // still on the side it starts from, about to come in
        // an elevated road is a slab: it scrambles up the side on the way in and back down on the way out
        const far = Math.abs(lat) - (v.hw + ctx.edgeTotal);
        if (far > 0) { const k = Math.min(1, far / (A - v.hw - ctx.edgeTotal)); climb = 1 - k * k * (3 - 2 * k); }
        // climbs over the barrier
        const over = Math.abs(lat) - v.hw;
        if (over > -0.4 && over < ctx.edgeTotal + h.radius + 0.4) {
          const k = (over + 0.4) / (ctx.edgeTotal + h.radius + 0.8);
          lift = (d.climb ?? 1) * wallH * Math.sin(Math.PI * k) ** 0.6;
        }
      } else {
        tele = u < v.wait && u > v.wait - HAZARD_WARN;         // lives on the road (always `active`): the ring just blinks before it sets off
      }
    }
    ctx.sample(h.t + along / line.L, s);
    h.lateral = lat;
    h.x = s.pos.x + s.right.x * lat; h.z = s.pos.z + s.right.z * lat;
    const outside = Math.abs(lat) > v.hw + ctx.edgeTotal;
    h.y = s.pos.y * climb + lift;
    const tl = Math.hypot(s.tangent.x, s.tangent.z) || 1;
    h.vx = s.right.x * dLat + (s.tangent.x / tl) * dAlong; h.vz = s.right.z * dLat + (s.tangent.z / tl) * dAlong;
    h.active = enabled && active; h.warn = enabled && warn;
    // ---- view ----
    const g = v.group;
    g.visible = enabled;
    g.position.set(h.x, h.y, h.z);
    const moving = h.vx * h.vx + h.vz * h.vz > 1e-6;
    if (h.path === 'cross' || h.path === 'sweep') {
      // faces the way it goes (or will go next); `face` turns the model (a crab walks sideways)
      const dir = dLat !== 0 ? Math.sign(dLat) : lat < 0 ? 1 : -1;
      h.heading = Math.atan2(s.right.x * dir, s.right.z * dir) + (d.face || 0);
    } else if (moving) h.heading = Math.atan2(h.vx, h.vz) + (d.face || 0);
    const body = v.body;
    body.rotation.set(0, d.spin ? tau * d.spin : h.heading, 0);
    body.position.y = d.bob && (moving || d.spin) ? Math.abs(Math.sin(tau * (d.bobRate || 9))) * d.bob : 0;
    if (d.roll && h.path !== 'orbit') {                        // rolls like a ball: about the road direction
      const turn = lat / (d.rollRadius || h.radius);
      body.rotation.set(turn * s.tangent.z / tl, 0, -turn * s.tangent.x / tl);
      body.position.y = d.rollRadius || h.radius;
    }
    if (d.tilt) { body.rotation.x = Math.sin(tau * 5) * d.tilt; body.rotation.z = Math.cos(tau * 5) * d.tilt; }
    if (d.animate) d.animate(body, tau, h);
    v.ring.visible = !outside;
    const blink = Math.sin(time * 14) > 0;
    tele = enabled && tele;
    v.ringMat.opacity = tele ? (blink ? 0.85 : 0.2) : h.active ? 0.45 + 0.2 * Math.sin(time * 7) : 0.18;
    if (v.stripMat) v.stripMat.opacity = tele || (h.active && h.path === 'cross') ? (blink ? 0.95 : 0.35) : 0.3;
    return tele || (h.active && h.path === 'cross');
  };
  const setTime = (time) => {
    clock = +time || 0;
    let alarm = false;
    for (const v of views) if (place(v, clock)) alarm = true;
    lampMat.color.setHex(alarm && enabled ? (Math.sin(clock * 14) > 0 ? 0xff2a1a : 0x5a1410) : 0x401010);
  };
  setTime(0);
  return {
    hazards,
    setTime,
    setEnabled(on) { enabled = !!on; setTime(clock); },
  };
}

// ---------------------------------------------------------------------------------------------
// Junctions: a striped bollard on the nose where two barriers meet, and a sign over every fork.
// ---------------------------------------------------------------------------------------------
const _jv = new THREE.Vector3();
function buildJunctions(ctx) {
  const { def, edge, batch } = ctx;
  const S = def.forkSign || {};
  for (const B of ctx.branches) {
    const keep = ctx.edgeKeep[B.index + 1];
    for (const end of [0, 1]) {
      const inner = -(end ? B.sideOut : B.side);            // the branch's barrier that faces the main road
      const K = keep[inner];
      let iN = -1;
      if (end === 0) { for (let i = 0; i < B.N - 4; i++) if (K[i] && K[i + 1] && K[i + 2] && K[i + 3]) { iN = i; break; } }
      else { for (let i = B.N - 1; i > 3; i--) if (K[i] && K[i - 1] && K[i - 2] && K[i - 3]) { iN = i; break; } }
      if (iN < 0) continue;
      // the nose bollard: where the barrier starts, moved on until it stands clear of the other road
      const at = (i) => { const lat = inner * (B.hw[i] + edge.kerb + edge.wall * 0.5); return [B.px[i] + B.rx[i] * lat, B.pz[i] + B.rz[i] * lat]; };
      const dir = end === 0 ? 1 : -1;
      while (iN > 3 && iN < B.N - 4 && ctx.onOtherRoad(B.index + 1, ...at(iN), 1.1)) iN += dir;
      const [x, z] = at(iN), y = B.py[iN];
      const hb = def.wall.height + 0.8;
      const stripes = S.stripes || [0xffd21f, 0x1b1b22];
      for (let k = 0; k < 4; k++) batch.cyl('matte', 0.62, 0.62, hb / 4, x, y - 0.05 + (k * hb) / 4, z, stripes[k % stripes.length], 12);
      batch.sphere('glow', 0.4, x, y + hb + 0.2, z, S.lamp ?? 0xff8a1e, 1, 1, 1, 10, 7);
      if (end === 1 || B.def.sign === false) continue;
      // sign over the fork, facing the cars that come up to it
      const h = Math.atan2(B.tx[iN], B.tz[iN]);
      // (high enough over whichever road is higher under it: the main road can climb away from the branch)
      let yTop = y;
      for (const e of [-4.4, 0, 4.4]) {
        const q = ctx.project(_jv.set(x + Math.cos(h) * e, 0, z - Math.sin(h) * e));
        if (q && Number.isFinite(q.y)) yTop = Math.max(yTop, q.y);
      }
      const bw = 8.4, bh = 2.4, by = yTop + 5.4;
      const tex = ctx.tex(1024, 292, TX.drawForkSign(B.name, B.side, S.bg ?? '#1c2140', S.fg ?? '#ffffff', S.accent ?? '#ffd21f'), { clamp: true });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), new THREE.MeshBasicMaterial({ map: tex, color: tex ? 0xffffff : 0x1c2140 }));
      const fx = Math.sin(h), fz = Math.cos(h);
      m.position.set(x - fx * 0.3, by + bh / 2, z - fz * 0.3);
      m.rotation.y = h + Math.PI;
      m.name = 'forksign';
      ctx.add(m);
      batch.box('matte', bw + 0.4, bh + 0.4, 0.45, x, by - 0.2, z, S.frame ?? 0x30343f, h);
      batch.cyl('matte', 0.22, 0.26, by - y + 0.1, x + fx * 0.25, y, z + fz * 0.25, S.frame ?? 0x30343f, 8);
    }
  }
}

/** Keep scenery out of the flight path of shortcut ramps: a row of solid footprints from the lip to the landing. */
function reserveCorridors(ctx) {
  for (const r of ctx.ramps) {
    if (!r.shortcut) continue;
    for (let u = r.len + 4; u < r.flight + 6; u += 5) {
      const x = r.x + r.fx * u, z = r.z + r.fz * u;
      if (ctx.clearance(x, z) > 0.5) ctx.solids.push({ name: 'shortcut-corridor', x, z, r: 6 });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------

export function createTrack(def) {
  const ctx = new TrackContext(def);
  const { line } = ctx;
  buildRoad(ctx);
  buildEdges(ctx);
  if (!def.arena) { // an arena has no start line and no bends to sign
    buildGantry(ctx);
    buildChevrons(ctx);
  }
  buildJunctions(ctx);
  buildRamps(ctx);
  const boostPads = buildBoostPads(ctx);
  const startGrid = buildGrid(ctx);
  const pickupSpots = buildPickups(ctx);
  buildAirCrates(ctx, pickupSpots);
  const obstacles = buildObstacles(ctx);
  /** @type {any} */ (ctx).obstacles = obstacles;
  const surf = buildSurfaces(ctx);
  const hoopSet = buildHoops(ctx);
  const haz = buildHazards(ctx);
  reserveCorridors(ctx);

  def.decorate(ctx); // theme: lights, sky, ground, scenery, obstacle visuals
  const kickables = buildKickables(ctx);
  addLife(ctx); // the start-line crowd and each map's moving things (looks only)
  const ramps = ctx.ramps;

  for (const m of ctx.batch.build(ctx.mats, ctx.flags)) ctx.group.add(m);
  ctx.group.updateMatrixWorld(true);

  /** @type {number[][] & { branches?: number[][][] }} */
  const minimap = [];
  // (an arena: its outer wall, so every car's dot is inside the shape)
  let outSide = 0;
  if (def.arena) {
    const ax = line.px[0] + line.rx[0] * line.hw[0] - line.cx, az = line.pz[0] + line.rz[0] * line.hw[0] - line.cz;
    const bx = line.px[0] - line.rx[0] * line.hw[0] - line.cx, bz = line.pz[0] - line.rz[0] * line.hw[0] - line.cz;
    outSide = ax * ax + az * az > bx * bx + bz * bz ? 1 : -1;
  }
  for (let k = 0; k < 120; k++) {
    const i = Math.floor((k / 120) * line.N);
    const o = outSide * line.hw[i];
    minimap.push([line.px[i] + line.rx[i] * o, line.pz[i] + line.rz[i] * o]);
  }
  // (extra) branch polylines for the HUD minimap, open, from fork to merge
  minimap.branches = ctx.branches.map((B) => {
    const pts = [], n = Math.max(8, Math.round(B.L / 6));
    for (let k = 0; k <= n; k++) { const i = Math.round((k / n) * (B.N - 1)); pts.push([B.px[i], B.pz[i]]); }
    return pts;
  });
  let meshCount = 0, lightCount = 0, triangles = 0;
  ctx.group.traverse((/** @type {any} */ o) => {
    if (o.isMesh) {
      meshCount++;
      const g = o.geometry;
      const n = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
      triangles += n * (o.isInstancedMesh ? o.count : 1);
    }
    if (o.isLight) lightCount++;
  });

  let disposed = false;
  const track = {
    id: def.id,
    name: def.name,
    group: ctx.group,
    background: ctx.background,
    fog: ctx.fog,
    length: line.L,
    sample: ctx.sample,
    // (an arena is crossed in every direction: a car is always matched to the nearest piece of the ring, never
    // to the piece it was on a moment ago)
    project: def.arena ? (pos, hint, out) => ctx.project(pos, undefined, out) : ctx.project,
    arena: def.arena ? { outSide, name: def.name } : null, // Battery battle: a closed floor round an island, no laps
    startGrid,
    pickupSpots,
    obstacles: obstacles.filter((o) => !o.kick).map((o) => ({ x: o.x, z: o.z, radius: o.radius })),
    boostPads: boostPads.map((p) => ({ x: p.x, z: p.z, radius: p.radius, heading: p.heading, t: p.t, branch: p.branch })),
    minimap,
    // ---- extras: jump ramps + kickable props ----
    ramps, // [{ x, z, y, heading, fx, fz, lx, lz, len, hw, h, t, lat, type, profile, hEnd, exitSlope, shortcut, yaw }]
    rampContact: (x, z, pad, out) => (ramps.length ? rampContact(ramps, x, z, pad, out) : null),
    kickables, // [{ kind, mesh, x, y, z, radius, rest, height, mass, bounce, roll }] (x, y, z = home on the road)
    // ---- "game feel" additions (CONTRACT-FEEL.md section 2) ----
    hoops: hoopSet.hoops, // [{ x, y, z, heading, radius, t, ramp }] rings on the boosted flight path of ramps
    hoopHit: (i) => hoopSet.hit(i), // play the "collected" pop of hoop i
    surfaces: surf.zones, // [{ kind, grip, drag, bump, color, t0, t1, lat0, lat1, ... }]
    surfaceAt: surf.surfaceAt, // (t, lateral, branch = -1) -> zone | null
    hazards: haz.hazards, // [{ kind, name, x, y, z, radius, vx, vz, mode, active, warn, ... }] moved by setHazardTime
    setHazardTime: haz.setTime, // (seconds): positions are a pure function of this clock
    setHazardsEnabled: haz.setEnabled, // (bool): time trial / multiplayer switch them off
    features: (def.features || []).slice(),
    // ---- branches: alternative roads between two points of the main loop ----
    // sample(t, out, branch) follows branch `branch` where t lies in its range; project() reports .branch
    branches: ctx.branches.map((B) => ({
      index: B.index, name: B.name, t0: B.t0, t1: B.t1, length: B.L, span: B.span, halfWidth: B.maxHW,
      side: B.side, sideOut: B.sideOut, kind: B.def.kind || 'alt', road: B.def.road && B.def.road.style || null,
      tSplit: B.tSplit, tJoin: B.tJoin, // (racing t where the two road surfaces part / meet again)
    })),
    update(dt, time) {
      for (const f of ctx.anims) f(dt, time);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (ctx.group.parent) ctx.group.parent.remove(ctx.group);
      disposeObject(ctx.group);
      const bg = /** @type {any} */ (ctx.background);
      if (bg && bg.isTexture) bg.dispose();
      ctx.anims.length = 0;
    },
    // ---- extras beyond the contract ----
    sun: ctx.sun, // the shadow-casting DirectionalLight (its target is also inside group)
    sunDirection: ctx.sunDir.clone(), // unit vector from the scene towards the sun
    followShadow: (target, range) => ctx.followShadow(target, range), // re-centre shadow frustum on a Vector3
    center: new THREE.Vector3(line.cx, 0, line.cz),
    radius: line.radius, // bounding radius of the centerline around `center`
    samples: line.N,
    ceilingHeight: /** @type {any} */ (ctx).ceilingHeight ?? null, // indoor tracks: keep cameras below this (ceiling/walls are see-through from outside)
    wallOffset: ctx.edgeTotal, // visual barrier sits this far outside ±halfWidth (kerb strip in between)
    debug: { footprints: ctx.footprints, meshCount, lightCount, triangles: Math.round(triangles), line, branches: ctx.branches, lines: ctx.lines, edgeKeep: /** @type {any} */ (ctx).edgeKeep },
  };
  return track;
}
