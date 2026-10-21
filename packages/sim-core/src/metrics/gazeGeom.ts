// Gaze pass geometry (spec §11.1): per level, wall faces (room boundaries minus door segments, cut into ≤ face_chunk_m
// chunks, one per room side), door segments, obstacle prisms, a uniform cell index over them, the first-hit ray cast
// used by G and the 3D line of sight used by E. Pure geometry: no RNG, no clock, no sim state.
import { edges, pointInPolygon, segIntersect, signedArea, subtractSegs, type Pt } from '../geom';
import type { Plan } from '../plan/schema';

const INDEX_CELL_M = 1.0; // A: cell of the primitive index
const MARGIN_M = 1.0;
const P_FACE = 0, P_DOOR = 1, P_OBST = 2;

export interface Face {
  id: string; room: number; /** plan room index */ roomId: string; a: Pt; b: Pt; len: number;
  /** Inward unit normal (into `room`). */ nx: number; ny: number; facade: boolean; nU: number;
}
export interface GObstacle { plan: number; id: string; poly: Pt[]; H: number; x0: number; y0: number; x1: number; y1: number }
export interface GDoor { seg: [Pt, Pt]; /** plan room indices (−1 = outside / unknown) */ a: number; b: number }

export interface LevelGeom {
  level: string; levelIndex: number;
  /** Plan room indices on this level; `roomLocal` maps a plan room index to its index here. */
  rooms: number[]; roomLocal: Map<number, number>;
  faces: Face[]; obstacles: GObstacle[]; doors: GDoor[];
  /** Index bounding box (rooms + margin). */
  gx0: number; gy0: number; gnx: number; gny: number; gc: number;
  /** Primitives: type, ref, segment. */
  ptype: Uint8Array; pref: Int32Array; pax: Float64Array; pay: Float64Array; pbx: Float64Array; pby: Float64Array;
  /** CSR: primitives per index cell; rooms per cell (bbox); obstacles per cell (bbox). */
  cStart: Int32Array; cItems: Int32Array; rStart: Int32Array; rItems: Int32Array; oStart: Int32Array; oItems: Int32Array;
  /** Rooms' bounding box (floor grid origin). */
  bx0: number; by0: number; bx1: number; by1: number;
  stamp: Int32Array; stampN: number;
}

function csr(n: number, lists: number[][]): { start: Int32Array; items: Int32Array } {
  const start = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + lists[i].length;
  const items = new Int32Array(start[n]);
  for (let i = 0; i < n; i++) items.set(lists[i], start[i]);
  return { start, items };
}

/** Liang–Barsky: does segment a–b meet the box [x0, x1] × [y0, y1]? */
function segHitsBox(ax: number, ay: number, bx: number, by: number, x0: number, y0: number, x1: number, y1: number): boolean {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  const p = [-dx, dx, -dy, dy], q = [ax - x0, x1 - ax, ay - y0, y1 - ay];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return false; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}

/**
 * Exterior plate of a level (the §2.1 `desk.hot_desk_score` plate, `population/deskScore.ts`, same constants): the union
 * of the room polygons with gaps up to 2 × 1.0 m closed; "outside" is what floods in from beyond the bounding box.
 * Returns a predicate "point is outside the plate".
 */
function plateOutside(polys: Pt[][]): (p: Pt) => boolean {
  const CELL = 0.5, GAP = 1.0;
  if (!polys.length) return () => true;
  const pts = polys.flat();
  const pad = GAP + 2 * CELL;
  const x0 = Math.min(...pts.map((p) => p[0])) - pad, y0 = Math.min(...pts.map((p) => p[1])) - pad;
  const nx = Math.ceil((Math.max(...pts.map((p) => p[0])) + pad - x0) / CELL) + 1;
  const ny = Math.ceil((Math.max(...pts.map((p) => p[1])) + pad - y0) / CELL) + 1;
  const at = (i: number, j: number): Pt => [x0 + (i + 0.5) * CELL, y0 + (j + 0.5) * CELL];
  const inside = new Uint8Array(nx * ny);
  for (const poly of polys) {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - x0) / CELL)), i1 = Math.min(nx - 1, Math.ceil((Math.max(...xs) - x0) / CELL));
    const j0 = Math.max(0, Math.floor((Math.min(...ys) - y0) / CELL)), j1 = Math.min(ny - 1, Math.ceil((Math.max(...ys) - y0) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!inside[j * nx + i] && pointInPolygon(at(i, j), poly)) inside[j * nx + i] = 1;
  }
  const k = Math.round(GAP / CELL);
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
  return ([x, y]) => {
    const i = Math.floor((x - x0) / CELL), j = Math.floor((y - y0) / CELL);
    return i < 0 || j < 0 || i >= nx || j >= ny || out[j * nx + i] === 1;
  };
}

/** Probe distance outward from a face midpoint for the facade test (A): beyond the 1.0 m gap closing of the plate. */
const FACADE_PROBE_M = 1.75;

export function buildLevelGeom(plan: Plan, levelIndex: number, faceChunk: number, furnitureTop: number): LevelGeom {
  const level = plan.levels[levelIndex].id;
  const eps = plan.epsilon_m;
  const rooms: number[] = [];
  plan.rooms.forEach((r, i) => { if (r.level === level) rooms.push(i); });
  const roomLocal = new Map(rooms.map((r, i) => [r, i]));
  const roomIdx = new Map(plan.rooms.map((r, i) => [r.id, i]));
  const levelDoors = plan.doors.filter((d) => d.level === level);
  const doorSegs = levelDoors.map((d) => d.segment);
  const outside = plateOutside(rooms.map((i) => plan.rooms[i].polygon));

  const faces: Face[] = [];
  for (const ri of rooms) {
    const r = plan.rooms[ri];
    const ccw = signedArea(r.polygon) > 0;
    edges(r.polygon).forEach((e, ei) => {
      subtractSegs(e, doorSegs, eps).forEach((s, si) => {
        const L = Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]);
        if (!(L > 0)) return;
        const n = Math.ceil(L / faceChunk - 1e-9);
        const ux = (s[1][0] - s[0][0]) / L, uy = (s[1][1] - s[0][1]) / L;
        const nx = ccw ? -uy : uy, ny = ccw ? ux : -ux;
        for (let k = 0; k < n; k++) {
          const a: Pt = k === 0 ? s[0] : [s[0][0] + ((s[1][0] - s[0][0]) * k) / n, s[0][1] + ((s[1][1] - s[0][1]) * k) / n];
          const b: Pt = k === n - 1 ? s[1] : [s[0][0] + ((s[1][0] - s[0][0]) * (k + 1)) / n, s[0][1] + ((s[1][1] - s[0][1]) * (k + 1)) / n];
          const len = L / n;
          const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
          faces.push({
            id: `${r.id}:e${ei}.${si}:${k}`, room: ri, roomId: r.id, a, b, len, nx, ny,
            facade: outside([mx - nx * FACADE_PROBE_M, my - ny * FACADE_PROBE_M]), nU: 0,
          });
        }
      });
    });
  }

  const obstacles: GObstacle[] = [];
  plan.obstacles.forEach((o, i) => {
    if (o.level !== level) return;
    const xs = o.polygon.map((p) => p[0]), ys = o.polygon.map((p) => p[1]);
    const H = typeof o.height_m === 'number' && o.height_m > 0 ? o.height_m : furnitureTop;
    obstacles.push({ plan: i, id: o.id, poly: o.polygon, H, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
  });
  const doors: GDoor[] = levelDoors.map((d) => ({ seg: d.segment, a: roomIdx.get(d.rooms[0]) ?? -1, b: roomIdx.get(d.rooms[1]) ?? -1 }));

  // Bounding box of the rooms; index box with margin.
  const xs = rooms.flatMap((i) => plan.rooms[i].polygon.map((p) => p[0])), ys = rooms.flatMap((i) => plan.rooms[i].polygon.map((p) => p[1]));
  const bx0 = xs.length ? Math.min(...xs) : 0, by0 = ys.length ? Math.min(...ys) : 0;
  const bx1 = xs.length ? Math.max(...xs) : 0, by1 = ys.length ? Math.max(...ys) : 0;
  const gc = INDEX_CELL_M, gx0 = bx0 - MARGIN_M, gy0 = by0 - MARGIN_M;
  const gnx = Math.max(1, Math.ceil((bx1 + MARGIN_M - gx0) / gc)), gny = Math.max(1, Math.ceil((by1 + MARGIN_M - gy0) / gc));

  // Primitives.
  const prims: [number, number, Pt, Pt][] = [];
  faces.forEach((f, i) => prims.push([P_FACE, i, f.a, f.b]));
  doors.forEach((d, i) => prims.push([P_DOOR, i, d.seg[0], d.seg[1]]));
  obstacles.forEach((o, i) => { for (const e of edges(o.poly)) prims.push([P_OBST, i, e[0], e[1]]); });
  const N = prims.length;
  const ptype = new Uint8Array(N), pref = new Int32Array(N);
  const pax = new Float64Array(N), pay = new Float64Array(N), pbx = new Float64Array(N), pby = new Float64Array(N);
  const cells: number[][] = Array.from({ length: gnx * gny }, () => []);
  const tol = 1e-6;
  prims.forEach(([t, ref, a, b], k) => {
    ptype[k] = t; pref[k] = ref; pax[k] = a[0]; pay[k] = a[1]; pbx[k] = b[0]; pby[k] = b[1];
    const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - tol - gx0) / gc)), i1 = Math.min(gnx - 1, Math.floor((Math.max(a[0], b[0]) + tol - gx0) / gc));
    const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - tol - gy0) / gc)), j1 = Math.min(gny - 1, Math.floor((Math.max(a[1], b[1]) + tol - gy0) / gc));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cx0 = gx0 + i * gc - tol, cy0 = gy0 + j * gc - tol;
      if (segHitsBox(a[0], a[1], b[0], b[1], cx0, cy0, cx0 + gc + 2 * tol, cy0 + gc + 2 * tol)) cells[j * gnx + i].push(k);
    }
  });
  const c = csr(gnx * gny, cells);
  const boxLists = (boxes: { x0: number; y0: number; x1: number; y1: number }[]) => {
    const l: number[][] = Array.from({ length: gnx * gny }, () => []);
    boxes.forEach((b, k) => {
      const i0 = Math.max(0, Math.floor((b.x0 - tol - gx0) / gc)), i1 = Math.min(gnx - 1, Math.floor((b.x1 + tol - gx0) / gc));
      const j0 = Math.max(0, Math.floor((b.y0 - tol - gy0) / gc)), j1 = Math.min(gny - 1, Math.floor((b.y1 + tol - gy0) / gc));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) l[j * gnx + i].push(k);
    });
    return csr(gnx * gny, l);
  };
  const rb = boxLists(rooms.map((i) => {
    const p = plan.rooms[i].polygon;
    return { x0: Math.min(...p.map((q) => q[0])), y0: Math.min(...p.map((q) => q[1])), x1: Math.max(...p.map((q) => q[0])), y1: Math.max(...p.map((q) => q[1])) };
  }));
  const ob = boxLists(obstacles);
  return {
    level, levelIndex, rooms, roomLocal, faces, obstacles, doors, gx0, gy0, gnx, gny, gc,
    ptype, pref, pax, pay, pbx, pby, cStart: c.start, cItems: c.items, rStart: rb.start, rItems: rb.items, oStart: ob.start, oItems: ob.items,
    bx0, by0, bx1, by1, stamp: new Int32Array(N), stampN: 0,
  };
}

const cellAt = (g: LevelGeom, x: number, y: number) => {
  const i = Math.floor((x - g.gx0) / g.gc), j = Math.floor((y - g.gy0) / g.gc);
  return i < 0 || j < 0 || i >= g.gnx || j >= g.gny ? -1 : j * g.gnx + i;
};

/** Plan room index containing the point (first by plan order), else the nearest room within 0.5 m, else −1. */
export function roomAt(g: LevelGeom, plan: Plan, x: number, y: number): number {
  const c = cellAt(g, x, y);
  if (c < 0) return -1;
  let best = -1, bd = 0.5;
  for (let k = g.rStart[c]; k < g.rStart[c + 1]; k++) {
    const ri = g.rooms[g.rItems[k]];
    if (pointInPolygon([x, y], plan.rooms[ri].polygon)) return ri;
  }
  for (let k = g.rStart[c]; k < g.rStart[c + 1]; k++) {
    const ri = g.rooms[g.rItems[k]];
    for (const e of edges(plan.rooms[ri].polygon)) {
      const dx = e[1][0] - e[0][0], dy = e[1][1] - e[0][1], L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, ((x - e[0][0]) * dx + (y - e[0][1]) * dy) / L2)) : 0;
      const d = Math.hypot(x - e[0][0] - t * dx, y - e[0][1] - t * dy);
      if (d < bd) { bd = d; best = ri; }
    }
  }
  return best;
}

/** Local obstacle indices whose footprint contains the point. */
export function obstaclesAt(g: LevelGeom, x: number, y: number): number[] {
  const c = cellAt(g, x, y), out: number[] = [];
  if (c < 0) return out;
  for (let k = g.oStart[c]; k < g.oStart[c + 1]; k++) {
    const o = g.obstacles[g.oItems[k]];
    if (x >= o.x0 && x <= o.x1 && y >= o.y0 && y <= o.y1 && pointInPolygon([x, y], o.poly)) out.push(g.oItems[k]);
  }
  return out;
}

/** Static first-hit result of one ray (walls, doors, obstacle footprints), before bodies. */
export interface RayStatic {
  /** Distance where the ray ends: the wall hit, max_m, or the index box exit. */
  R: number;
  /** Face hit at R, or −1 (void: max_m or out of the index box). */
  face: number;
  /** Door crossings before R, ascending: distance, door (local). */
  doorT: number[]; doorI: number[];
  /** Obstacle footprint intervals before R: [r_in, r_out], obstacle (local). */
  obIn: number[]; obOut: number[]; obI: number[];
}

/** Ray (unit direction) vs segment: distance t along the ray, or Infinity. Endpoints inclusive (±1e-9). */
function rayHit(ox: number, oy: number, dx: number, dy: number, ax: number, ay: number, bx: number, by: number): number {
  const sx = bx - ax, sy = by - ay;
  const den = dx * sy - dy * sx;
  if (Math.abs(den) < 1e-12) return Infinity;
  const qx = ax - ox, qy = ay - oy;
  const t = (qx * sy - qy * sx) / den, u = (qx * dy - qy * dx) / den;
  return t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? t : Infinity;
}

/**
 * First-hit ray cast (§11.1): the nearest wall face within maxR (a face of the room on the viewer's side of a shared
 * wall: among faces hit at the same distance, the one whose inward normal faces the ray), the door crossings and
 * obstacle footprint intervals before it. `inside` = local obstacles whose footprint contains the origin.
 */
export function castRay(g: LevelGeom, ox: number, oy: number, dx: number, dy: number, maxR: number, inside: readonly number[]): RayStatic {
  const res: RayStatic = { R: 0, face: -1, doorT: [], doorI: [], obIn: [], obOut: [], obI: [] };
  let ci = Math.floor((ox - g.gx0) / g.gc), cj = Math.floor((oy - g.gy0) / g.gc);
  if (ci < 0 || cj < 0 || ci >= g.gnx || cj >= g.gny) return res;
  const stamp = ++g.stampN;
  if (stamp > 2e9) { g.stamp.fill(0); g.stampN = 1; }
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  let tmx = dx !== 0 ? (g.gx0 + (ci + (dx > 0 ? 1 : 0)) * g.gc - ox) / dx : Infinity;
  let tmy = dy !== 0 ? (g.gy0 + (cj + (dy > 0 ? 1 : 0)) * g.gc - oy) / dy : Infinity;
  const tdx = dx !== 0 ? g.gc / Math.abs(dx) : Infinity, tdy = dy !== 0 ? g.gc / Math.abs(dy) : Infinity;
  let best = Infinity;
  const faceCand: number[] = [], faceT: number[] = [];
  const obT: number[] = [], obK: number[] = [];
  let end = maxR, exited = false;
  for (;;) {
    const c = cj * g.gnx + ci;
    for (let k = g.cStart[c]; k < g.cStart[c + 1]; k++) {
      const p = g.cItems[k];
      if (g.stamp[p] === stamp) continue;
      g.stamp[p] = stamp;
      const t = rayHit(ox, oy, dx, dy, g.pax[p], g.pay[p], g.pbx[p], g.pby[p]);
      if (t === Infinity) continue;
      const ty = g.ptype[p];
      if (ty === P_FACE) { faceCand.push(g.pref[p]); faceT.push(t); if (t < best) best = t; }
      else if (ty === P_DOOR) { res.doorT.push(t); res.doorI.push(g.pref[p]); }
      else { obT.push(t); obK.push(g.pref[p]); }
    }
    const tExit = Math.min(tmx, tmy);
    if (best <= tExit || tExit >= maxR) break;
    if (tmx < tmy) { ci += sx; tmx += tdx; } else { cj += sy; tmy += tdy; }
    if (ci < 0 || cj < 0 || ci >= g.gnx || cj >= g.gny) { exited = true; end = Math.min(maxR, tExit); break; }
  }
  if (best <= maxR && (!exited || best <= end)) {
    res.R = best;
    let pick = -1, any = -1;
    for (let i = 0; i < faceCand.length; i++) {
      if (Math.abs(faceT[i] - best) > 1e-9) continue;
      const f = g.faces[faceCand[i]];
      if (any < 0 || faceCand[i] < any) any = faceCand[i];
      if (f.nx * dx + f.ny * dy < 0 && (pick < 0 || faceCand[i] < pick)) pick = faceCand[i];
    }
    res.face = pick >= 0 ? pick : any;
  } else res.R = end;
  const R = res.R;
  // Doors before R, ascending.
  if (res.doorT.length) {
    const ord = res.doorT.map((t, i) => i).filter((i) => res.doorT[i] < R).sort((a, b) => res.doorT[a] - res.doorT[b] || res.doorI[a] - res.doorI[b]);
    res.doorI = ord.map((i) => res.doorI[i]); res.doorT = ord.map((i) => res.doorT[i]);
  }
  // Obstacle intervals: crossings + origin containment, split at the crossings, inside parts by midpoint test.
  if (obT.length || inside.length) {
    const ids = [...new Set([...obK, ...inside])].sort((a, b) => a - b);
    for (const oi of ids) {
      const ts = [0];
      const own = obT.filter((t, i) => obK[i] === oi && t < R).sort((a, b) => a - b);
      for (const t of own) if (t - ts[ts.length - 1] > 1e-12) ts.push(t);
      if (R - ts[ts.length - 1] > 1e-12) ts.push(R); else ts[ts.length - 1] = R;
      const poly = g.obstacles[oi].poly;
      let open = -1;
      for (let i = 0; i + 1 < ts.length; i++) {
        const m = (ts[i] + ts[i + 1]) / 2;
        const inP = pointInPolygon([ox + dx * m, oy + dy * m], poly);
        if (inP && open < 0) open = ts[i];
        if (!inP && open >= 0) { res.obIn.push(open); res.obOut.push(ts[i]); res.obI.push(oi); open = -1; }
      }
      if (open >= 0) { res.obIn.push(open); res.obOut.push(R); res.obI.push(oi); }
    }
  }
  return res;
}

/**
 * E line of sight (§11.1): eye (ax, ay, za) to target (bx, by, zb). Blocked by any wall face crossing (doors are gaps;
 * the §7 `lineOfSight` predicate, endpoints inclusive) and by any obstacle whose `height_m` ≥ the line's height where it
 * crosses the footprint; bodies do not block (A).
 */
export function sightLine(g: LevelGeom, ax: number, ay: number, za: number, bx: number, by: number, zb: number): boolean {
  const D = Math.hypot(bx - ax, by - ay);
  if (D === 0) return true;
  const dx = (bx - ax) / D, dy = (by - ay) / D;
  let ci = Math.floor((ax - g.gx0) / g.gc), cj = Math.floor((ay - g.gy0) / g.gc);
  if (ci < 0 || cj < 0 || ci >= g.gnx || cj >= g.gny) return false;
  const stamp = ++g.stampN;
  if (stamp > 2e9) { g.stamp.fill(0); g.stampN = 1; }
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  let tmx = dx !== 0 ? (g.gx0 + (ci + (dx > 0 ? 1 : 0)) * g.gc - ax) / dx : Infinity;
  let tmy = dy !== 0 ? (g.gy0 + (cj + (dy > 0 ? 1 : 0)) * g.gc - ay) / dy : Infinity;
  const tdx = dx !== 0 ? g.gc / Math.abs(dx) : Infinity, tdy = dy !== 0 ? g.gc / Math.abs(dy) : Infinity;
  const A: Pt = [ax, ay], B: Pt = [bx, by];
  let obs: number[] | null = null;
  for (;;) {
    const c = cj * g.gnx + ci;
    for (let k = g.cStart[c]; k < g.cStart[c + 1]; k++) {
      const p = g.cItems[k];
      if (g.stamp[p] === stamp) continue;
      g.stamp[p] = stamp;
      const ty = g.ptype[p];
      if (ty === P_DOOR) continue;
      if (ty === P_FACE) {
        if (segIntersect([A, B], [[g.pax[p], g.pay[p]], [g.pbx[p], g.pby[p]]])) return false;
      } else if (g.obstacles[g.pref[p]].H >= Math.min(za, zb)) (obs ??= []).push(g.pref[p]);
    }
    const tExit = Math.min(tmx, tmy);
    if (tExit >= D) break;
    if (tmx < tmy) { ci += sx; tmx += tdx; } else { cj += sy; tmy += tdy; }
    if (ci < 0 || cj < 0 || ci >= g.gnx || cj >= g.gny) break;
  }
  // Obstacles tall enough to matter somewhere: their footprint part of the line, by crossings + midpoint tests.
  const extra = [...obstaclesAt(g, ax, ay), ...obstaclesAt(g, bx, by)].filter((o) => g.obstacles[o].H >= Math.min(za, zb));
  if (!obs && !extra.length) return true;
  const ids = [...new Set([...(obs ?? []), ...extra])].sort((a, b) => a - b);
  for (const oi of ids) {
    const o = g.obstacles[oi];
    const ts = [0, D];
    for (const e of edges(o.poly)) {
      const t = rayHit(ax, ay, dx, dy, e[0][0], e[0][1], e[1][0], e[1][1]);
      if (t < D) ts.push(t);
    }
    ts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < ts.length; i++) {
      if (ts[i + 1] - ts[i] <= 1e-12) continue;
      const m = (ts[i] + ts[i + 1]) / 2;
      if (!pointInPolygon([ax + dx * m, ay + dy * m], o.poly)) continue;
      const z0 = za + ((zb - za) * ts[i]) / D, z1 = za + ((zb - za) * ts[i + 1]) / D;
      if (Math.min(z0, z1) <= o.H) return false;
    }
  }
  return true;
}
