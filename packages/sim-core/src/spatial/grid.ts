// Walk grid v1 (spec §7): square cells, 8-connected, boundaries passable only at doors; A* + string pulling.
// Elements (owner 2026-10-20, elements): only blocking elements (walk = "blocks", §1.2) are read — a blocking polygon removes
// the cells whose centres it contains (the legacy rule), a blocking segment removes every grid edge that meets it; passable
// elements are invisible here, to the perch lattice and to VGA.
import { distPointSeg, edges, pointInPolygon, segIntersect, subtractSegs, dist, type Pt, type Seg } from '../geom';
import type { Plan } from '../plan/schema';
import { isBlocking } from '../plan/elements';
import { isPassable, resolveThreshold } from '../plan/thresholds';

export interface WalkGrid {
  level: string; x0: number; y0: number; cell: number; nx: number; ny: number;
  walkable: Uint8Array;
  /** Room index (into plan.rooms) per cell, -1 if none. */
  room: Int32Array;
  /** Bit d set ⇔ the move in DIRS[d] from this cell is legal. */
  nbr: Uint8Array;
  /** Room boundaries minus passable threshold segments, plus blocking polygon edges and blocking segments: what a straight line may not cross. */
  walls: Seg[];
  /** Door segments on this level (what a boundary crossing must pass through). */
  doors: Seg[];
  /** Grid-build warnings (§7): `W_ELEMENT_NO_CELL` for a blocking polygon that contains no walk-cell centre. */
  warnings: string[];
  /**
   * Steps / ramp crossing cost (§1.2 "the route cost adds that time"; owner 2026-10-22, D1–D10, step 1): extra A* cost [m]
   * per legal move (key cell × 8 + dir) that crosses a steps or ramp threshold, = its traversal time × walking speed.
   * Absent on a level with neither, so every legacy route is unchanged.
   */
  penalty?: Map<number, number>;
  /** The same level with steps closed (a wheelchair actor never takes steps, §1.2); built only when the level has steps. */
  noSteps?: WalkGrid;
}

/** Options of a walk grid (§7 as generalised, §1.2 steps / ramp). */
export interface GridOptions {
  /** Steps thresholds stay wall (the wheelchair grid). */
  closeSteps?: boolean;
  /** Speeds converting a steps / ramp traversal time into A* metres (defaults 1.34 m/s walking, 0.48 m/s on stairs, §2.1). */
  walk_mps?: number; stair_mps?: number;
}

export const DIRS: readonly [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];

export function buildGrid(plan: Plan, level: string, cell: number, opts: GridOptions = {}): WalkGrid {
  const eps = plan.epsilon_m;
  const rooms = plan.rooms.map((r, i) => [r, i] as const).filter(([r]) => r.level === level);
  const blocking = plan.obstacles.filter((o) => o.level === level && isBlocking(o));
  const polyEls = blocking.filter((o) => o.polygon), polys = polyEls.map((o) => o.polygon!);
  const segs = blocking.flatMap((o) => (o.segment ? [o.segment] : []));
  // Passable thresholds (door, opening, steps, ramp) open the boundary; glazed and half stay wall (§7 generalised).
  const opens = (d: Plan['doors'][number]) => isPassable(d) && !(opts.closeSteps && d.kind === 'steps');
  const doors = plan.doors.filter((d) => d.level === level && opens(d)).map((d) => d.segment);
  const xs = rooms.flatMap(([r]) => r.polygon.map((p) => p[0])), ys = rooms.flatMap(([r]) => r.polygon.map((p) => p[1]));
  const x0 = xs.length ? Math.min(...xs) : 0, y0 = ys.length ? Math.min(...ys) : 0;
  const nx = xs.length ? Math.ceil((Math.max(...xs) - x0) / cell) : 0, ny = ys.length ? Math.ceil((Math.max(...ys) - y0) / cell) : 0;
  const walkable = new Uint8Array(nx * ny), room = new Int32Array(nx * ny).fill(-1), nbr = new Uint8Array(nx * ny);
  const boundary = rooms.flatMap(([r]) => edges(r.polygon));
  const walls = [...boundary.flatMap((e) => subtractSegs(e, doors, eps)), ...polys.flatMap((p) => edges(p)), ...segs];
  const g: WalkGrid = { level, x0, y0, cell, nx, ny, walkable, room, nbr, walls, doors, warnings: [] };

  const holds = new Uint8Array(polys.length);
  for (let iy = 0; iy < ny; iy++)
    for (let ix = 0; ix < nx; ix++) {
      const c = centre(g, iy * nx + ix);
      const hit = rooms.find(([r]) => pointInPolygon(c, r.polygon));
      let inside = false;
      for (let k = 0; k < polys.length; k++) if (pointInPolygon(c, polys[k])) { inside = true; holds[k] = 1; }
      if (hit && !inside) { walkable[iy * nx + ix] = 1; room[iy * nx + ix] = hit[1]; }
    }
  // §7 (owner 2026-10-20, elements): a blocking footprint too thin for the grid removes no cell; say so.
  polyEls.forEach((o, k) => { if (!holds[k]) g.warnings.push(`W_ELEMENT_NO_CELL obstacles/${o.id}: blocking footprint holds no ${cell} m walk-cell centre on ${level}, so it blocks no walking; draw it as a segment`); });

  // Rule 2 (§7; owner decision 2026-10-20): a move from a cell of room R1 to a cell of room R2 ≠ R1 may cross room
  // boundaries only within eps + cell/2 of a door whose two rooms are {R1, R2} (loader-derived `door.rooms`), so a
  // doorframe ending near a third room's wall no longer opens that wall. Every boundary hit of the move is checked
  // against those doors, so a sub-eps gap between R1 and R2 (two hits) passes through their door, while a move through
  // a third room narrower than a cell (no cell centre in it) is blocked (A). A move inside one room (R1 = R2) has no
  // joining door, so it may cross no boundary at all (a diagonal clipping another room's corner is dropped). Cells
  // outside every room are not walkable and have no moves, so `outside` doors never open an interior crossing.
  const tol = eps + cell / 2;
  const levelDoors = plan.doors.filter((d) => d.level === level && opens(d));
  const joining = new Map<string, Seg[]>();
  const doorsJoining = (a: number, b: number) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    let v = joining.get(key);
    if (!v) {
      const ia = plan.rooms[a].id, ib = plan.rooms[b].id;
      v = levelDoors.filter((d) => (d.rooms[0] === ia && d.rooms[1] === ib) || (d.rooms[0] === ib && d.rooms[1] === ia)).map((d) => d.segment);
      joining.set(key, v);
    }
    return v;
  };
  const legalCrossing = (s: Seg, ra: number, rb: number) => {
    const via = ra === rb ? [] : doorsJoining(ra, rb);
    return boundary.every((e) => {
      const p = segIntersect(s, e);
      return !p || via.some((d) => distPointSeg(p, d) <= tol);
    });
  };
  const ok = (ix: number, iy: number) => ix >= 0 && iy >= 0 && ix < nx && iy < ny && walkable[iy * nx + ix] === 1;
  for (let iy = 0; iy < ny; iy++)
    for (let ix = 0; ix < nx; ix++) {
      if (!ok(ix, iy)) continue;
      const i = iy * nx + ix;
      for (let d = 0; d < 8; d++) {
        const [dx, dy] = DIRS[d];
        if (!ok(ix + dx, iy + dy)) continue;
        if (dx && dy && (!ok(ix + dx, iy) || !ok(ix, iy + dy))) continue;
        const j = (iy + dy) * nx + ix + dx;
        const move: Seg = [centre(g, i), centre(g, j)];
        // A blocking segment is a boundary no door opens, inside one room or across rooms (§7).
        if (legalCrossing(move, room[i], room[j]) && !segs.some((s) => meets(move, s))) nbr[i] |= 1 << d;
      }
    }
  // Steps / ramp crossing cost on the legal moves that cross them (A* only; the hold itself is a route leg, actor/route.ts).
  const held = levelDoors.map(resolveThreshold).filter((t) => t.crossing);
  if (held.length) {
    const walk = opts.walk_mps ?? 1.34, stair = opts.stair_mps ?? 0.48;
    const pen = new Map<number, number>();
    for (let i = 0; i < nx * ny; i++)
      for (let d = 0; d < 8; d++) {
        if (!(nbr[i] & (1 << d))) continue;
        const move: Seg = [centre(g, i), centre(g, i + DIRS[d][1] * nx + DIRS[d][0])];
        let extra = 0;
        for (const t of held) {
          const c = t.crossing!, seg = plan.doors.find((x) => x.id === t.id)!.segment;
          if (segIntersect(move, seg)) extra += (c.mode === 'steps' ? c.length_m / stair : c.length_m / (walk * c.speed_factor)) * walk;
        }
        if (extra > 0) pen.set(i * 8 + d, extra);
      }
    g.penalty = pen;
  }
  return g;
}

/** Segments meet (endpoints inclusive), collinear overlap included: a move along a blocking segment's line meets it. */
function meets(p: Seg, q: Seg): boolean {
  if (segIntersect(p, q)) return true;
  const [a, b] = p, [c, d] = q;
  const rx = b[0] - a[0], ry = b[1] - a[1];
  const cross = (x: number, y: number) => rx * (y - a[1]) - ry * (x - a[0]);
  const L = Math.hypot(rx, ry);
  if (Math.abs(cross(c[0], c[1])) > 1e-9 * L || Math.abs(cross(d[0], d[1])) > 1e-9 * L) return false;
  const t = (x: number, y: number) => ((x - a[0]) * rx + (y - a[1]) * ry) / (L * L);
  const t0 = t(c[0], c[1]), t1 = t(d[0], d[1]);
  return Math.max(t0, t1) >= -1e-12 && Math.min(t0, t1) <= 1 + 1e-12;
}

export function centre(g: WalkGrid, i: number): Pt {
  return [g.x0 + ((i % g.nx) + 0.5) * g.cell, g.y0 + (Math.floor(i / g.nx) + 0.5) * g.cell];
}

/** Walkable cell containing p, else the nearest walkable cell within 2 cells, else -1. */
export function cellOf(g: WalkGrid, p: Pt): number {
  const ix = Math.floor((p[0] - g.x0) / g.cell), iy = Math.floor((p[1] - g.y0) / g.cell);
  let best = -1, bd = Infinity;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const x = ix + dx, y = iy + dy;
      if (x < 0 || y < 0 || x >= g.nx || y >= g.ny || !g.walkable[y * g.nx + x]) continue;
      const d = dist(p, centre(g, y * g.nx + x));
      if (d < bd) { bd = d; best = y * g.nx + x; }
    }
  return best;
}

export const lineOfSight = (g: WalkGrid, a: Pt, b: Pt) => g.walls.every((w) => !segIntersect([a, b], w));

/** Cells reachable from cell `start` (BFS over legal moves). */
export function reachable(g: WalkGrid, start: number): Uint8Array {
  const seen = new Uint8Array(g.nx * g.ny), q = [start];
  seen[start] = 1;
  while (q.length) {
    const i = q.pop()!;
    for (let d = 0; d < 8; d++) {
      if (!(g.nbr[i] & (1 << d))) continue;
      const j = i + DIRS[d][1] * g.nx + DIRS[d][0];
      if (!seen[j]) { seen[j] = 1; q.push(j); }
    }
  }
  return seen;
}

/**
 * A* (octile) from `from` to `to`, then string pulling to a polyline. null if unreachable.
 * `forbidden[roomIndex]` = 1 blocks that room's cells (access classes, spec §1.4); the straight-line shortcut is then
 * taken only inside one room (a chord through two aligned doors of a forbidden room is not checked, A).
 */
export function findPath(g: WalkGrid, from: Pt, to: Pt, forbidden?: Uint8Array): Pt[] | null {
  const s = cellOf(g, from), t = cellOf(g, to);
  if (s < 0 || t < 0) return null;
  if (forbidden && (forbidden[g.room[s]] || forbidden[g.room[t]])) return null;
  if ((!forbidden || g.room[s] === g.room[t]) && lineOfSight(g, from, to)) return [from, to];
  const n = g.nx * g.ny, gs = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), closed = new Uint8Array(n);
  const [tx, ty] = [t % g.nx, Math.floor(t / g.nx)];
  const h = (i: number) => { const dx = Math.abs(i % g.nx - tx), dy = Math.abs(Math.floor(i / g.nx) - ty); return g.cell * (Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy)); };
  const heap = new Heap();
  gs[s] = 0; heap.push(s, h(s));
  while (heap.size) {
    const i = heap.pop();
    if (i === t) break;
    if (closed[i]) continue;
    closed[i] = 1;
    for (let d = 0; d < 8; d++) {
      if (!(g.nbr[i] & (1 << d))) continue;
      const j = i + DIRS[d][1] * g.nx + DIRS[d][0];
      if (forbidden && forbidden[g.room[j]]) continue;
      const c = gs[i] + (d < 4 ? g.cell : g.cell * Math.SQRT2) + (g.penalty?.get(i * 8 + d) ?? 0);
      if (c < gs[j]) { gs[j] = c; prev[j] = i; heap.push(j, c + h(j)); }
    }
  }
  if (gs[t] === Infinity) return null;
  const cells: Pt[] = [];
  for (let i = t; i !== -1; i = prev[i]) cells.push(centre(g, i));
  const pts = [from, ...cells.reverse(), to];
  // String pulling: from each anchor jump to the farthest point still in line of sight.
  const out: Pt[] = [from];
  let cur = from;
  for (let i = 0; i < pts.length - 1;) {
    let k = pts.length - 1;
    while (k > i + 1 && !lineOfSight(g, cur, pts[k])) k--;
    if (k === i + 1 && !lineOfSight(g, cur, pts[k])) {
      // A raw grid move the door tolerance (ε + cell/2, §7) allowed but which clips the wall beside the door:
      // go through the door opening instead, then keep pulling from there (P2 gate path.never_crosses_wall).
      const via = doorVia(g, cur, pts[k]);
      if (via && (via[0] !== cur[0] || via[1] !== cur[1]) && lineOfSight(g, cur, via)) { out.push(via); cur = via; continue; }
    }
    out.push(pts[k]);
    cur = pts[k];
    i = k;
  }
  return out;
}

/** Point inside the door opening nearest to where the move a→b crosses the door's line; null if no door is near. */
function doorVia(g: WalkGrid, a: Pt, b: Pt): Pt | null {
  let best: Pt | null = null, bd = Infinity;
  for (const [d0, d1] of g.doors) {
    const dx = d1[0] - d0[0], dy = d1[1] - d0[1], L = Math.hypot(dx, dy);
    const rx = b[0] - a[0], ry = b[1] - a[1], den = rx * dy - ry * dx;
    if (L === 0 || Math.abs(den) < 1e-12) continue;
    const t = ((d0[0] - a[0]) * dy - (d0[1] - a[1]) * dx) / den; // where the move meets the door's infinite line
    if (t < -1e-9 || t > 1 + 1e-9) continue;
    const x: Pt = [a[0] + t * rx, a[1] + t * ry];
    const off = distPointSeg(x, [d0, d1]);
    if (off > g.cell / 2 + 0.05 || off >= bd) continue;
    // Inset from the jambs by ≥ 0.3 m (or a third of a narrow door) so a frame-to-frame chord around this vertex stays in the opening.
    const m = Math.min(0.3, L / 3), s = Math.max(m, Math.min(L - m, ((x[0] - d0[0]) * dx + (x[1] - d0[1]) * dy) / L));
    best = [d0[0] + (dx * s) / L, d0[1] + (dy * s) / L]; bd = off;
  }
  return best;
}

export const polylineLength = (p: Pt[]) => p.slice(1).reduce((s, q, i) => s + dist(p[i], q), 0);

class Heap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size() { return this.ids.length; }
  push(id: number, key: number) {
    const { ids, keys } = this;
    let i = ids.length;
    ids.push(id); keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      ids[i] = ids[p]; keys[i] = keys[p]; i = p;
    }
    ids[i] = id; keys[i] = key;
  }
  pop(): number {
    const { ids, keys } = this;
    const top = ids[0], id = ids.pop()!, key = keys.pop()!;
    if (ids.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= ids.length) break;
        if (c + 1 < ids.length && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= key) break;
        ids[i] = ids[c]; keys[i] = keys[c]; i = c;
      }
      ids[i] = id; keys[i] = key;
    }
    return top;
  }
}
