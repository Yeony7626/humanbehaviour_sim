// 3D view model (P6 scope addition "3D browser view", decisions rows "Real plan supplied" and "ARCH540 3D model"):
// a pure description of one level in metres, plan frame (x, y, z-up), built from the loaded plan (contract 1) plus the
// raw plan.json for fields the loader does not type (obstacle names, glass hints). No three.js, no DOM: unit-tested in
// Node. Nothing here names a plan, room or level; everything is found by tag, type or keyword.
import type { Plan, Pt } from '@behavior-sim/sim-core';
import { referenceCores, cutCoreDoors } from '../drawing/referenceCores';
import { liftShaft } from '../drawing/liftShaft';
import { contextOfPlan, contextRoomsOf } from '../view/residentialContext';
import { contextOpenToBelow, openToBelow } from '../view/contextRegistry';

/** Owner-confirmed heights (decisions row "ARCH540 3D model: furniture as blocks and heights"; browser use = A). */
export const CEILING_M = 2.75;
export const DEFAULT_FTF_M = 4.0;
export const CHAIR_M = 0.45;
/** A: drawing constants not in the plan. */
export const WALL_T_M = 0.1;
export const SLAB_T_M = 0.2;
export const LIFT_CAR_W_M = 2.0;
export const LIFT_CAR_D_M = 2.2;

/** `top`: a half-height wall (a half threshold, §11.3: to its height_m); absent = full height. */
export interface WallSeg { a: Pt; b: Pt; glass: boolean; top?: number }
/** Vertical prism over a plan polygon; z relative to the level floor. */
export interface Prism { id: string; polygon: Pt[]; z0: number; z1: number; kind: string }
export interface LevelModel {
  id: string; index: number; name: string;
  /** Floor elevation (level `elevation_m`) and floor-to-floor height. */
  z: number; ftf: number;
  rooms: { id: string; polygon: Pt[] }[];
  walls: WallSeg[];
  furniture: Prism[];
  cores: Prism[];
  chairs: Pt[];
  bbox: { x0: number; y0: number; x1: number; y1: number };
  /** Residential (not simulated), spec §11.8 W11: context room outlines of this level (hatched floor via the drape, light
   *  grey walls, no people). Present only when the level has any. */
  context?: { id: string; polygon: Pt[] }[];
}

type RawObstacle = { id?: string; label?: string; name?: string; kind?: string; type?: string; height_m?: number; glass?: boolean; level?: string; polygon?: Pt[];
  /** Elements (owner 2026-10-20, elements): a thin vertical plane, a raised underside, sight kind. */
  segment?: [Pt, Pt]; thickness_m?: number; bottom_m?: number; see_through?: string; category?: string };

/**
 * Furniture height by keyword over the raw obstacle's id / label / name / kind / type (explicit `height_m` wins).
 * Owner values: desks / benching 0.75, screens 1.2, counters 1.05, copy / storage 1.2–1.8; columns and core = full
 * floor height. Keyword table and the split of the storage band = A.
 */
export function obstacleHeight(o: RawObstacle, ftf: number): { h: number; kind: string } {
  if (typeof o.height_m === 'number' && o.height_m > 0) return { h: o.height_m, kind: 'explicit' };
  const s = [o.kind, o.type, o.label, o.name, o.id].filter((x) => typeof x === 'string').join(' ').toLowerCase();
  const has = (re: RegExp) => re.test(s);
  if (has(/glass|partition|\bwall\b/)) return { h: CEILING_M, kind: has(/glass/) ? 'glass' : 'partition' };
  if (has(/screen/)) return { h: 1.2, kind: 'screen' };
  if (has(/counter|reception|servery|island|\bbar\b|\bhigh\b/)) return { h: 1.05, kind: 'counter' };
  if (has(/locker|shelv|shelf|bookcase|\btall\b/)) return { h: 1.8, kind: 'storage' };
  if (has(/cabinet|storage|cupboard/)) return { h: 1.5, kind: 'storage' };
  if (has(/credenza|filing|\bfile\b|copier|\bcopy\b|printer/)) return { h: 1.2, kind: 'storage' };
  if (has(/desk|bench|workstation|\bpod\b|table/)) return { h: 0.75, kind: 'desk' };
  // Structure last: furniture words win (a pod in a wing's "core" zone stays a desk); building cores come from vertical links.
  if (has(/\bcol\b|column|pillar/)) return { h: ftf, kind: 'structure' };
  return { h: 0.75, kind: 'default' };
}

/** Glass hint (A: the schema has no marking): raw room `glass: true` or `walls: "glass"` makes its edges glass. */
function glassRooms(raw: unknown): Set<string> {
  const out = new Set<string>();
  const rooms = (raw as { rooms?: { id?: string; glass?: unknown; walls?: unknown }[] } | null)?.rooms;
  if (Array.isArray(rooms)) for (const r of rooms) if (r && typeof r.id === 'string' && (r.glass === true || r.walls === 'glass')) out.add(r.id);
  return out;
}

interface Line { dx: number; dy: number; c: number; solid: [number, number][]; glass: [number, number][] }

/** Union of intervals (gap ≤ tol merges). */
export function unionIntervals(iv: [number, number][], tol: number): [number, number][] {
  const s = iv.map(([a, b]) => (a <= b ? [a, b] : [b, a]) as [number, number]).sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  for (const [a, b] of s) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + tol) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}

/** a minus every interval of cut. */
export function subtractIntervals(a: [number, number][], cut: [number, number][]): [number, number][] {
  let cur = a.slice();
  for (const [c0, c1] of cut) {
    const next: [number, number][] = [];
    for (const [s0, s1] of cur) {
      if (c1 <= s0 || c0 >= s1) { next.push([s0, s1]); continue; }
      if (c0 > s0) next.push([s0, c0]);
      if (c1 < s1) next.push([c1, s1]);
    }
    cur = next;
  }
  return cur;
}

/**
 * Walls of one level: every room boundary edge, shared edges once (collinear edges clustered by direction and offset,
 * their intervals unioned), minus the door segments on that line (openings run to the ceiling, as briefed).
 */
export function wallSegments(plan: Plan, levelId: string, glass: Set<string> = new Set()): WallSeg[] {
  const tol = Math.max(0.02, 2 * (plan.epsilon_m || 0));
  const lines: Line[] = [];
  const lineOf = (a: Pt, b: Pt, tolC: number, create: boolean): { L: Line; t0: number; t1: number } | null => {
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return null;
    dx /= len; dy /= len;
    if (dx < -1e-9 || (Math.abs(dx) <= 1e-9 && dy < 0)) { dx = -dx; dy = -dy; }
    const c = -dy * a[0] + dx * a[1];
    let L = lines.find((l) => Math.abs(l.dx * dy - l.dy * dx) < 2e-3 && Math.abs(l.c - c) < tolC);
    if (!L) { if (!create) return null; L = { dx, dy, c, solid: [], glass: [] }; lines.push(L); }
    return { L, t0: L.dx * a[0] + L.dy * a[1], t1: L.dx * b[0] + L.dy * b[1] };
  };
  const voids = openToBelow(plan); // open to below: no wall of its own; a shared edge comes from the real room
  for (const r of plan.rooms) {
    if (r.level !== levelId || voids.has(r.id)) continue;
    const n = r.polygon.length;
    for (let i = 0; i < n; i++) {
      const hit = lineOf(r.polygon[i], r.polygon[(i + 1) % n], tol, true);
      if (hit) (glass.has(r.id) ? hit.L.glass : hit.L.solid).push([Math.min(hit.t0, hit.t1), Math.max(hit.t0, hit.t1)]);
    }
  }
  const doorCuts = new Map<Line, [number, number][]>();
  for (const d of plan.doors) {
    if (d.level !== levelId) continue;
    const hit = lineOf(d.segment[0], d.segment[1], 0.1, false); // doors may sit a few cm off the wall line
    if (hit) { const a = doorCuts.get(hit.L) ?? []; a.push([Math.min(hit.t0, hit.t1), Math.max(hit.t0, hit.t1)]); doorCuts.set(hit.L, a); }
  }
  const out: WallSeg[] = [];
  for (const L of lines) {
    const cuts = doorCuts.get(L) ?? [];
    const g = subtractIntervals(unionIntervals(L.glass, tol), cuts);
    const s = subtractIntervals(subtractIntervals(unionIntervals(L.solid, tol), unionIntervals(L.glass, tol)), cuts);
    const pt = (t: number): Pt => [L.dx * t - L.dy * L.c, L.dy * t + L.dx * L.c];
    for (const [t0, t1] of s) if (t1 - t0 > 1e-3) out.push({ a: pt(t0), b: pt(t1), glass: false });
    for (const [t0, t1] of g) if (t1 - t0 > 1e-3) out.push({ a: pt(t0), b: pt(t1), glass: true });
  }
  // Thresholds (§11.3 "On screen", 3D; owner 2026-10-22, D1–D10, step 1): every threshold cuts the wall above; a glazed one
  // is drawn translucent full height, a half one to its height_m; door, opening, steps and ramp stay empty.
  for (const d of plan.doors) {
    if (d.level !== levelId) continue;
    if (d.kind === 'glazed') out.push({ a: d.segment[0], b: d.segment[1], glass: true });
    if (d.kind === 'half') out.push({ a: d.segment[0], b: d.segment[1], glass: false, top: d.height_m ?? 1.1 });
  }
  return out;
}

const rect = (cx: number, cy: number, ux: number, uy: number, w: number, d: number): Pt[] => {
  // Rectangle with width w along u and depth d along the normal n = (−uy, ux), starting at the centre line.
  const nx = -uy, ny = ux, hx = (ux * w) / 2, hy = (uy * w) / 2;
  return [[cx - hx, cy - hy], [cx + hx, cy + hy], [cx + hx + nx * d, cy + hy + ny * d], [cx - hx + nx * d, cy - hy + ny * d]];
};

function nearestEdge(poly: Pt[], p: Pt): { a: Pt; b: Pt; dist: number; foot: Pt } | null {
  let best: { a: Pt; b: Pt; dist: number; foot: Pt } | null = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey;
    if (l2 < 1e-12) continue;
    const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2)), foot: Pt = [a[0] + u * ex, a[1] + u * ey];
    const dist = Math.hypot(p[0] - foot[0], p[1] - foot[1]);
    if (!best || dist < best.dist) best = { a, b, dist, foot };
  }
  return best;
}

/**
 * Core blocks (vertical links) at full floor-to-floor height. Stair: the stop's room polygon when that room is tagged
 * `stair`, else a width × length box at the stop. Lift: a car LIFT_CAR_W × LIFT_CAR_D behind the nearest edge of the
 * stop's room (the landing door side), else centred on the stop. Footprints beyond the plan = A.
 */
export function coreBlocks(plan: Plan, levelId: string, ftf: number): Prism[] {
  const trace = referenceCores(plan, levelId);
  if (trace) return trace.lifts.map(l => ({ id: l.id, polygon: l.poly, z0: -0.01, z1: 0, kind: 'elevator' }));
  const out: Prism[] = [];
  const seenRooms = new Set<string>();
  for (const l of plan.vertical_links) for (const s of l.stops) {
    if (s.level !== levelId || (l.type as string) === 'ramp') continue;
    const room = plan.rooms.find((r) => r.id === s.room);
    if (l.type === 'stair') {
      if (room && room.tag === 'stair') {
        if (seenRooms.has(room.id)) continue;
        seenRooms.add(room.id);
        out.push({ id: l.id, polygon: room.polygon, z0: 0, z1: ftf, kind: 'stair' });
      } else {
        const w = l.stair?.width_m ?? 1.2, len = l.stair?.length_m ?? 3;
        out.push({ id: l.id, polygon: rect(s.point[0], s.point[1] - len / 2, 1, 0, w, len), z0: 0, z1: ftf, kind: 'stair' });
      }
      continue;
    }
    const shaft = liftShaft(plan, s.level, s.point);
    const e = room ? nearestEdge(room.polygon, s.point) : null;
    if (shaft) {
      // Native import: the source shaft outline (the stop point is the landing outside the lift door).
      out.push({ id: l.id, polygon: shaft, z0: 0, z1: ftf, kind: 'elevator' });
    } else if (e && e.dist < 1.5 && room) {
      let ux = e.b[0] - e.a[0], uy = e.b[1] - e.a[1];
      const n = Math.hypot(ux, uy); ux /= n; uy /= n;
      // Normal pointing away from the room interior (test a point just past the edge against the room centroid side).
      const cx = room.polygon.reduce((a, p) => a + p[0], 0) / room.polygon.length, cy = room.polygon.reduce((a, p) => a + p[1], 0) / room.polygon.length;
      if (-uy * (cx - e.foot[0]) + ux * (cy - e.foot[1]) > 0) { ux = -ux; uy = -uy; }
      out.push({ id: l.id, polygon: rect(e.foot[0], e.foot[1], ux, uy, LIFT_CAR_W_M, LIFT_CAR_D_M), z0: 0, z1: ftf, kind: 'elevator' });
    } else {
      out.push({ id: l.id, polygon: rect(s.point[0], s.point[1] - LIFT_CAR_D_M / 2, 1, 0, LIFT_CAR_W_M, LIFT_CAR_D_M), z0: 0, z1: ftf, kind: 'elevator' });
    }
  }
  return out;
}

/** Level elevations: `elevation_m` as given; if two levels share one (bad data), stack by floor-to-floor instead. */
export function levelElevations(plan: Plan): number[] {
  const z = plan.levels.map((l) => l.elevation_m);
  if (new Set(z).size === z.length) return z;
  let acc = 0;
  return plan.levels.map((l) => { const v = acc; acc += l.floor_to_floor_m ?? DEFAULT_FTF_M; return v; });
}

export function buildLevelModel(plan: Plan, raw: unknown, index: number): LevelModel {
  const lv = plan.levels[index];
  const ftf = lv.floor_to_floor_m ?? DEFAULT_FTF_M;
  const z = levelElevations(plan)[index];
  // Open to below (owner 2026-11-06): an upper volume has no floor slab, drape or walls; its outline still sizes the level box.
  const voids = openToBelow(plan), onLevel = plan.rooms.filter((r) => r.level === lv.id);
  const rooms = onLevel.filter((r) => !voids.has(r.id)).map((r) => ({ id: r.id, polygon: r.polygon }));
  const voidPts = onLevel.filter((r) => voids.has(r.id)).flatMap((r) => r.polygon);
  const trace = referenceCores(plan, lv.id);
  const originalWalls = wallSegments(plan, lv.id, glassRooms(raw));
  const walls = trace ? [...cutCoreDoors(originalWalls, trace), ...trace.lifts.flatMap(l => l.walls)] : originalWalls;
  // Include the shaft floor in the drawing drape; the trace never changes navigable rooms in the simulation.
  if (trace) rooms.push(...trace.lifts.map(l => ({id: `drawing-${l.id}`, polygon:l.poly})));
  const furniture: Prism[] = [];
  for (const o of plan.obstacles as RawObstacle[]) {
    if (o.level !== lv.id) continue;
    const glazed = o.see_through === 'glazed';
    // A segment element is drawn as a thin slab of its drawing thickness (default 0.1 m); the model reads it as a plane.
    let poly = o.polygon;
    if (!poly && Array.isArray(o.segment)) {
      const [a, b] = o.segment, L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = (o.thickness_m ?? 0.1) / 2;
      const nx = (-(b[1] - a[1]) / L) * t, ny = ((b[0] - a[0]) / L) * t;
      poly = [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]];
    }
    if (!Array.isArray(poly) || poly.length < 3) continue;
    const { h, kind } = obstacleHeight({ ...o, kind: o.kind ?? o.category }, ftf);
    furniture.push({ id: o.id ?? '', polygon: poly, z0: Math.max(0, Math.min(o.bottom_m ?? 0, h)), z1: h, kind: glazed ? 'glass' : kind });
  }
  // Imported programme estimates locate actors; source footprints provide the furniture.
  const chairs = plan.targets.filter((t) => t.level === lv.id && (t.type === 'desk' || t.type === 'seat') && !/^(?:(pdf|native)-estimated-|revit-approach-)/.test(t.id)).map((t) => t.point);
  const cores = coreBlocks(plan, lv.id, ftf);
  let context = contextRoomsOf(raw, lv.id);
  if (!context.length) context = (contextOfPlan(plan)?.rooms ?? []).filter((r) => r.level === lv.id).map((r) => ({ id: r.id, polygon: r.polygon }));
  // Context and open to below (owner 2026-11-06): a context section on another floor than its base has no slab, drape or
  // walls of its own in 3D; its outline still sizes the level box.
  const ctxVoids = contextOpenToBelow(plan), ctxVoidPts = context.filter((r) => ctxVoids.has(r.id)).flatMap((r) => r.polygon);
  context = context.filter((r) => !ctxVoids.has(r.id));
  const pts = rooms.flatMap((r) => r.polygon).concat(voidPts, ctxVoidPts, cores.flatMap((c) => c.polygon), context.flatMap((r) => r.polygon));
  const bbox = pts.length
    ? { x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) }
    : { x0: 0, y0: 0, x1: 1, y1: 1 };
  return { id: lv.id, index, name: lv.name ?? lv.id, z, ftf, rooms, walls, furniture, cores, chairs, bbox, ...(context.length ? { context } : {}) };
}
