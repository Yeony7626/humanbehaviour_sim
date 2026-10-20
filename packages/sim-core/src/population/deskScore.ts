// Hot-desk preference score (spec §2.1 `desk.hot_desk_score`, §8 desk assignment; owner 2026-10-20). Geometry only, no seed:
// score = w_window × window + w_quiet × quiet, each term normalised to [0, 1] over the `assigned` desks of one anchor room.
//   window: closeness to the exterior plate boundary (plan.json has no glazing data; window proxy, A).
//   quiet: distance from the nearest circulation room (`is_circulation`, §1.2) on the level (A).
import { distPointSeg, edges, pointInPolygon, type Pt } from '../geom';
import type { Plan, Room, Target } from '../plan/schema';

const CELL_M = 0.5; // A: raster cell of the plate outline
const GAP_M = 1.0; // A: gaps up to 2 × GAP_M between drawn rooms (walls, undrawn strips) are closed as part of the plate

/**
 * Distance from a point to the exterior plate boundary of a level (A). The plate is the union of the level's room polygons
 * with gaps of up to 2 × GAP_M closed; "outside" is what is reachable from beyond the plan's bounding box without crossing
 * the plate. Room edges facing an enclosed gap (an undrawn corridor, a digitising gap between offices) are not exterior;
 * on ARCH540 about 400 m of room edges are not shared with another room but face such gaps. Distances are to the outer
 * cells' centres, a constant offset of ≈ GAP_M that the normalisation removes.
 */
export function exteriorDistance(rooms: Room[]): (p: Pt) => number {
  if (!rooms.length) return () => Infinity;
  const pts = rooms.flatMap((r) => r.polygon);
  const pad = GAP_M + 2 * CELL_M;
  const x0 = Math.min(...pts.map((p) => p[0])) - pad, y0 = Math.min(...pts.map((p) => p[1])) - pad;
  const nx = Math.ceil((Math.max(...pts.map((p) => p[0])) + pad - x0) / CELL_M) + 1;
  const ny = Math.ceil((Math.max(...pts.map((p) => p[1])) + pad - y0) / CELL_M) + 1;
  const at = (i: number, j: number): Pt => [x0 + (i + 0.5) * CELL_M, y0 + (j + 0.5) * CELL_M];
  const inside = new Uint8Array(nx * ny);
  for (const r of rooms) {
    const xs = r.polygon.map((p) => p[0]), ys = r.polygon.map((p) => p[1]);
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - x0) / CELL_M)), i1 = Math.min(nx - 1, Math.ceil((Math.max(...xs) - x0) / CELL_M));
    const j0 = Math.max(0, Math.floor((Math.min(...ys) - y0) / CELL_M)), j1 = Math.min(ny - 1, Math.ceil((Math.max(...ys) - y0) / CELL_M));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!inside[j * nx + i] && pointInPolygon(at(i, j), r.polygon)) inside[j * nx + i] = 1;
  }
  // Dilate by GAP_M (disk), then flood the outside from the raster border over non-plate cells.
  const k = Math.round(GAP_M / CELL_M);
  const solid = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!inside[j * nx + i]) continue;
    for (let dj = -k; dj <= k; dj++) for (let di = -k; di <= k; di++) {
      const a = i + di, b = j + dj;
      if (a >= 0 && b >= 0 && a < nx && b < ny && di * di + dj * dj <= k * k) solid[b * nx + a] = 1;
    }
  }
  const out = new Uint8Array(nx * ny), q: number[] = [];
  const push = (c: number) => { if (!solid[c] && !out[c]) { out[c] = 1; q.push(c); } };
  for (let i = 0; i < nx; i++) { push(i); push((ny - 1) * nx + i); }
  for (let j = 0; j < ny; j++) { push(j * nx); push(j * nx + nx - 1); }
  for (let h = 0; h < q.length; h++) {
    const c = q[h], i = c % nx, j = (c - i) / nx;
    if (i > 0) push(c - 1); if (i < nx - 1) push(c + 1); if (j > 0) push(c - nx); if (j < ny - 1) push(c + nx);
  }
  const rim: Pt[] = [];
  for (const c of q) {
    const i = c % nx, j = (c - i) / nx;
    if ((i > 0 && solid[c - 1]) || (i < nx - 1 && solid[c + 1]) || (j > 0 && solid[c - nx]) || (j < ny - 1 && solid[c + nx])) rim.push(at(i, j));
  }
  return (p) => rim.reduce((m, r) => Math.min(m, Math.hypot(p[0] - r[0], p[1] - r[1])), Infinity);
}

/** Distance from a point to the nearest of the given rooms (0 inside one); Infinity when there is none. */
function roomDistance(rooms: Room[], p: Pt): number {
  let m = Infinity;
  for (const r of rooms) {
    if (pointInPolygon(p, r.polygon)) return 0;
    for (const e of edges(r.polygon)) m = Math.min(m, distPointSeg(p, e));
  }
  return m;
}

/** Min–max to [0, 1] over a set; a constant or non-finite set maps to 0 (the term then does not rank). */
function normalise(v: number[]): number[] {
  const f = v.filter(Number.isFinite);
  if (!f.length) return v.map(() => 0);
  const lo = Math.min(...f), hi = Math.max(...f);
  return v.map((x) => (Number.isFinite(x) && hi > lo ? (x - lo) / (hi - lo) : 0));
}

/** Hot-desk score of every `assigned` desk of the given office anchor rooms, by target id. */
export function hotDeskScores(plan: Plan, anchorRooms: Room[], w: { w_window: number; w_quiet: number }): Map<string, number> {
  const out = new Map<string, number>();
  const ext = new Map<string, (p: Pt) => number>();
  for (const r of anchorRooms) {
    const desks: Target[] = plan.targets.filter((t) => t.room === r.id && t.assignment === 'assigned');
    if (!desks.length) continue;
    if (!ext.has(r.level)) ext.set(r.level, exteriorDistance(plan.rooms.filter((x) => x.level === r.level)));
    const dExt = ext.get(r.level)!, circ = plan.rooms.filter((x) => x.level === r.level && x.is_circulation);
    const win = normalise(desks.map((t) => -dExt(t.point)));
    const quiet = normalise(desks.map((t) => roomDistance(circ, t.point)));
    desks.forEach((t, i) => out.set(t.id, w.w_window * win[i] + w.w_quiet * quiet[i]));
  }
  return out;
}
