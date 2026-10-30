// Preloaded moves (spec §11.2 "Preloaded moves"; owner 2026-10-22, tier 2). A template is a pure function
// (stated plan, params) → Edit[]; "Test this →" on a diagnosis move expands its template on the open plan's stated file
// and preloads the list in the What-if, where the user adjusts the parameters before running. The expanded list is what
// is hashed (variant_hash) and run; the parameters are not hashed (they ride in the variant record's `origin`).
// Defaults are A (decided at the P6 human gate). Every placement choice the spec leaves open is an explicit parameter.
//
// Step 3 (owner 2026-10-22, D1–D10, step 3, D9; spec §11.2 "Generic placement rules"): the five generic rules replace the
// four paused templates — add-opening (was add-door), add-places, split-space (was split-largest-meeting), grow-room with
// unstated targets, add-amenity(X) (generalises add-room). `Move.manual` is retired. Each rule is a pure function
// (stated, params, ctx?) → Edit[]; `ctx.edgeTraffic` is optional and rule warnings (W_PLACEMENT, W_TARGETS) go to
// `ctx.warnings`. Tags come from the loaded plan (`loadPlan` = `resolveLabel`, §14 "matchLabel aligned with resolveLabel").
import {
  LIBRARY, TAG_DEFAULTS, centroid, distPointSeg, enclosedTags, isBlocking, isPassable, loadPlan, matchLabel, overlapArea, pointInPolygon, polygonArea, polygonEdges,
  roomGroups, sharedBoundary, type Plan, type PlanEdit, type ProgrammeTag, type Pt,
} from '@behavior-sim/sim-core';
import type { MoveAction } from '../app/diagnosis/derive';

export type TemplateName = 'grow-room' | 'add-room' | 'widen-door' | 'merge-rooms' | 'add-service-point' | 'clear-walkway'
  | 'add-opening' | 'add-places' | 'split-space' | 'add-amenity';
export const TEMPLATES: readonly TemplateName[] = ['grow-room', 'add-room', 'widen-door', 'merge-rooms', 'add-service-point', 'clear-walkway',
  'add-opening', 'add-places', 'split-space', 'add-amenity'];
/** The five generic placement rules (§11.2, step 3). */
export const PLACEMENT_RULES: readonly TemplateName[] = ['add-opening', 'add-places', 'split-space', 'grow-room', 'add-amenity'];
/**
 * Optional context of a placement rule (§11.2): per room edge (polygon edge order), `edgeTraffic` = the count of base
 * quick-look frame chords passing within 2 m on the non-room side, and `edgeCrossing` = the sum and count of those same
 * chords' crossing points projected onto the edge, in metres along it from its first vertex (owner 2026-10-29,
 * add-opening at the crossing points); plus the rule's warnings.
 */
export interface PlacementCtx { edgeTraffic?: number[]; edgeCrossing?: ({ sum: number; count: number } | null)[]; warnings?: unknown[] }

export interface GrowRoomParams { room: string; N: number; /** Edge index; default = the edge shared longest with a non-circulation room (ties: lower index). */ edge?: number }
export interface AddRoomParams {
  level: string; /** A point in the parent room; the new room goes against the parent's wall nearest to it. */ pin: Pt;
  tag: ProgrammeTag; label: string; /** Along the wall [m]. */ w: number; /** Into the parent [m]. */ d: number; capacity: number;
  id: string; door_id: string; /** Door width [m] (default 0.9). */ door_w?: number;
}
export interface WidenDoorParams { door: string; /** Total widening [m], about the door's centre (default 0.3). */ by: number }
export interface MergeRoomsParams { rooms: [string, string] }
export interface AddServicePointParams { service_point: string; /** Direction along the counter (unit-normalised). */ along: Pt; target_id: string; id: string; /** [m], default 1.2. */ offset?: number }
export interface ClearWalkwayParams { room: string; /** Clear width [m] (default 1.6). */ width: number; /** The walk route, a polyline. */ route: Pt[] }
export type TemplateParams = GrowRoomParams | AddRoomParams | WidenDoorParams | MergeRoomsParams | AddServicePointParams | ClearWalkwayParams;

/** Template defaults (A, spec §11.2 table; settled at the P6 human gate). */
export const ADD_ROOM_DEFAULTS: Record<'meeting' | 'wc' | 'cafe-kitchen', { label: string; w: number; d: number; capacity: number }> = {
  meeting: { label: 'Meeting Room', w: 3.6, d: 3.0, capacity: 6 },
  wc: { label: 'WC', w: 1.8, d: 2.2, capacity: 1 },
  'cafe-kitchen': { label: 'Kitchenette', w: 2.4, d: 3.0, capacity: 4 },
};
export const DOOR_W_M = 0.9, WIDEN_BY_M = 0.3, WALKWAY_W_M = 1.6, SERVICE_OFFSET_M = 1.2;
/** add-opening for a programme that is not enclosed (§11.2, A). */
export const OPENING_W_M = 1.2;

type Stated = { rooms: any[]; doors: any[]; targets: any[]; obstacles: any[]; service_points: any[]; synonyms?: Record<string, ProgrammeTag>; epsilon_m?: number };
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const tagOf = (s: Stated, r: any): ProgrammeTag => r.tag ?? (typeof r.label === 'string' ? matchLabel(r.label, s.synonyms) : undefined) ?? 'other';
const isCirculation = (s: Stated, r: any) => r.is_circulation ?? TAG_DEFAULTS[tagOf(s, r)].circ;
/** Capacity as the loader derives it (stated, else ⌊area ÷ density⌋; unit by bedrooms). */
export function capacityOf(s: Stated, r: any): number {
  if (r.capacity !== undefined) return r.capacity;
  const tag = tagOf(s, r);
  if (tag === 'unit') { const b = r.unit?.bedrooms ?? 0; return b === 0 ? 1 : 2 + (b - 1); }
  return Math.floor(polygonArea(r.polygon) / (r.density_m2_per_person ?? TAG_DEFAULTS[tag].density));
}
/** The stated targets of a room (stated `room`, else containment). */
export const statedTargetsIn = (s: Stated, r: any) => s.targets.filter((t: any) => t.level === r.level && (t.room === r.id || (t.room === undefined && pointInPolygon(t.point, r.polygon))));

/** Length of edge k of room r shared with non-circulation rooms of its level. */
function sharedWithRooms(s: Stated, r: any, k: number): number {
  const P: Pt[] = r.polygon, a = P[k], b = P[(k + 1) % P.length], L = dist(a, b);
  if (!L) return 0;
  const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, eps = s.epsilon_m ?? 0.01;
  const off = (p: Pt) => Math.abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux), along = (p: Pt) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
  let tot = 0;
  for (const q of s.rooms) {
    if (q.id === r.id || q.level !== r.level || isCirculation(s, q)) continue;
    for (const [c, d] of polygonEdges(q.polygon as Pt[])) {
      if (off(c) > eps || off(d) > eps) continue;
      const lo = Math.max(0, Math.min(along(c), along(d))), hi = Math.min(L, Math.max(along(c), along(d)));
      if (hi > lo) tot += hi - lo;
    }
  }
  return tot;
}
/** The grow edge (§11.2): shared longest with a non-circulation room; ties go to the lower index. */
export function growEdge(s: Stated, r: any): number {
  let edge = 0, best = -1;
  (r.polygon as Pt[]).forEach((_, k) => { const l = sharedWithRooms(s, r, k); if (l > best + 1e-9) { best = l; edge = k; } });
  return edge;
}
/** Whether grow-room is available for a room: always from step 3 (stated targets regenerate; unstated ones re-derive at load). */
export const growRoomAvailable = (s: Stated, roomId: string) => s.rooms.some((x) => x.id === roomId);

/** Distance from point p to polyline route. */
const distToRoute = (p: Pt, route: Pt[]) => (route.length === 1 ? dist(p, route[0]) : Math.min(...route.slice(1).map((q, i) => distPointSeg(p, [route[i], q]))));
/** A footprint within `r` of a route: a vertex or route point within r, or the route crossing it. */
function footprintNear(poly: Pt[] | undefined, seg: [Pt, Pt] | undefined, route: Pt[], r: number): boolean {
  const pts: Pt[] = poly ?? seg ?? [];
  if (pts.some((p) => distToRoute(p, route) <= r)) return true;
  const es: [Pt, Pt][] = poly ? polygonEdges(poly) : seg ? [seg] : [];
  for (const q of route) if (es.some((e) => distPointSeg(q, e) <= r) || (poly && pointInPolygon(q, poly))) return true;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i];
    for (const [c, d] of es) {
      const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
      if (!den) continue;
      const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den, u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true;
    }
  }
  return false;
}

/** The rectangle an add-room puts against the parent's nearest wall, and the parent. */
export function addRoomRect(s: Stated, p: AddRoomParams): { from: any; polygon: Pt[]; door: [Pt, Pt] } | null {
  const from = s.rooms.find((x) => x.level === p.level && pointInPolygon(p.pin, x.polygon));
  if (!from) return null;
  const es = polygonEdges(from.polygon as Pt[]);
  const k = es.reduce((bi, e, i) => (distPointSeg(p.pin, e) < distPointSeg(p.pin, es[bi]) ? i : bi), 0);
  const [a, b] = es[k], L = dist(a, b), u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], inw: Pt = [-u[1], u[0]];
  // Centre on the pin's projection, kept within the wall when the wall is long enough.
  let t = (p.pin[0] - a[0]) * u[0] + (p.pin[1] - a[1]) * u[1];
  if (L >= p.w) t = Math.min(Math.max(t, p.w / 2), L - p.w / 2);
  const c: Pt = [a[0] + t * u[0], a[1] + t * u[1]], h = p.w / 2;
  const p0: Pt = [c[0] - u[0] * h, c[1] - u[1] * h], p1: Pt = [c[0] + u[0] * h, c[1] + u[1] * h];
  const p2: Pt = [p1[0] + inw[0] * p.d, p1[1] + inw[1] * p.d], p3: Pt = [p0[0] + inw[0] * p.d, p0[1] + inw[1] * p.d];
  const m: Pt = [(p2[0] + p3[0]) / 2, (p2[1] + p3[1]) / 2], dh = (p.door_w ?? DOOR_W_M) / 2;
  return { from, polygon: [p0, p1, p2, p3], door: [[m[0] - u[0] * dh, m[1] - u[1] * dh], [m[0] + u[0] * dh, m[1] + u[1] * dh]] };
}

/**
 * Expand a template on a stated plan (never modified). Throws on an unknown template or a missing entity. A placement rule
 * returns [] when it gives no edit list (add-amenity's new-plan fallback; add-opening that cannot fit).
 */
export function expandTemplate(template: string, stated: unknown, params: object, ctx: PlacementCtx = {}): PlanEdit[] {
  const s = stated as Stated, p = params as any;
  const warn = (w: string) => { (ctx.warnings ??= []).push(w); };
  switch (template as TemplateName) {
    case 'add-opening': return addOpening(s, p, ctx, warn);
    case 'add-places': return addPlaces(s, p, warn);
    case 'split-space': return splitSpace(s, p, warn);
    case 'add-amenity': return addAmenity(s, p);
    case 'grow-room': {
      const r = s.rooms.find((x) => x.id === p.room);
      if (!r) throw new Error(`grow-room: no room ${p.room}`);
      const st = statedTargetsIn(s, r);
      if (!st.length) {
        // §11.2 "grow-room, unstated targets": move_edge only; targets re-derive by §1.2 at load. Offset = (N − places) ×
        // (area ÷ places) ÷ edge length; places = the room's targets as loaded (the auto lattice).
        const P = loaded(s), places = P ? P.targets.filter((t) => t.room === r.id).length : capacityOf(s, r);
        const A = polygonArea(r.polygon), m2 = places > 0 ? A / places : (r.density_m2_per_person ?? TAG_DEFAULTS[tagOf(s, r)].density);
        const edge = Number.isInteger(p.edge) ? p.edge : growEdge(s, r);
        const [a, b] = polygonEdges(r.polygon as Pt[])[edge];
        return [{ op: 'move_edge', kind: 'room', id: r.id, edge, offset_m: ((p.N - places) * m2) / dist(a, b) }];
      }
      const seats = r.capacity ?? st.length, m2 = polygonArea(r.polygon) / seats;
      const edge = Number.isInteger(p.edge) ? p.edge : growEdge(s, r);
      const [a, b] = polygonEdges(r.polygon as Pt[])[edge];
      return [
        { op: 'move_edge', kind: 'room', id: r.id, edge, offset_m: ((p.N - seats) * m2) / dist(a, b) },
        { op: 'modify', kind: 'room', id: r.id, set: { capacity: p.N } },
        { op: 'regenerate_targets', kind: 'room', id: r.id },
      ];
    }
    case 'add-room': {
      const q = p as AddRoomParams, rect = addRoomRect(s, q);
      if (!rect) throw new Error(`add-room: no room under the pin (${q.pin.join(', ')}) on ${q.level}`);
      const out: PlanEdit[] = [];
      for (const o of s.obstacles) {
        if (o.level !== q.level) continue;
        const hit = o.polygon ? overlapArea(o.polygon, rect.polygon) > 0 || o.polygon.some((v: Pt) => pointInPolygon(v, rect.polygon))
          : o.segment ? footprintNear(undefined, o.segment, [...rect.polygon, rect.polygon[0]], 0) || o.segment.some((v: Pt) => pointInPolygon(v, rect.polygon)) : false;
        if (hit) out.push({ op: 'remove', id: o.id } as unknown as PlanEdit);
      }
      out.push({ op: 'carve', kind: 'room', from: rect.from.id, room: { id: q.id, level: q.level, label: q.label, tag: q.tag, capacity: q.capacity, polygon: rect.polygon } });
      out.push({ op: 'add', kind: 'door', entity: { id: q.door_id, level: q.level, segment: rect.door } });
      return out;
    }
    case 'widen-door': {
      const d = s.doors.find((x) => x.id === p.door);
      if (!d) throw new Error(`widen-door: no door ${p.door}`);
      const [a, b] = d.segment as [Pt, Pt], L = dist(a, b), u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], h = (p.by ?? WIDEN_BY_M) / 2;
      return [{ op: 'modify', kind: 'door', id: d.id, set: { segment: [[a[0] - u[0] * h, a[1] - u[1] * h], [b[0] + u[0] * h, b[1] + u[1] * h]] } }];
    }
    case 'merge-rooms': {
      const [ia, ib] = p.rooms as [string, string];
      const a = s.rooms.find((x) => x.id === ia), b = s.rooms.find((x) => x.id === ib);
      if (!a || !b) throw new Error(`merge-rooms: no room ${!a ? ia : ib}`);
      return [{ op: 'merge', kind: 'room', ids: [ia, ib] }, { op: 'modify', kind: 'room', id: ia, set: { capacity: capacityOf(s, a) + capacityOf(s, b) } }];
    }
    case 'add-service-point': {
      const sp = s.service_points.find((x) => x.id === p.service_point);
      const t = sp && s.targets.find((x) => x.id === sp.target);
      if (!sp || !t) throw new Error(`add-service-point: no service point ${p.service_point} with a stated counter`);
      const n = Math.hypot(p.along[0], p.along[1]) || 1, off = p.offset ?? SERVICE_OFFSET_M;
      const point: Pt = [t.point[0] + (p.along[0] / n) * off, t.point[1] + (p.along[1] / n) * off];
      return [
        { op: 'add', kind: 'target', entity: { id: p.target_id, level: t.level, point, type: 'counter', assignment: 'shared' } },
        { op: 'add', kind: 'service_point', entity: { id: p.id, level: sp.level, target: p.target_id, servers: 1, service_time: structuredClone(sp.service_time) } },
      ];
    }
    case 'clear-walkway': {
      const r = s.rooms.find((x) => x.id === p.room);
      if (!r) throw new Error(`clear-walkway: no room ${p.room}`);
      const half = (p.width ?? WALKWAY_W_M) / 2, route = p.route as Pt[], out: PlanEdit[] = [];
      for (const o of s.obstacles) if (o.level === r.level && isBlocking(o) && footprintNear(o.polygon, o.segment, route, half)) out.push({ op: 'remove', id: o.id } as unknown as PlanEdit);
      for (const t of s.targets) if (t.level === r.level && distToRoute(t.point, route) <= half + 1e-9) out.push({ op: 'remove', kind: 'target', id: t.id });
      return out;
    }
    default:
      throw new Error(`template ${template} is not built (owner question open)`);
  }
}

/** What "Test this →" puts in the What-if for a move: the expanded list of a plan-edit move; null for any other. */
export function preloadEdits(action: MoveAction | null | undefined, stated: unknown): PlanEdit[] | null {
  if (!action || action.kind !== 'plan-edit') return null;
  return expandTemplate(action.template, stated, structuredClone(action.params));
}

// ---------------------------------------------------------------------------------------------------------------------
// The generic placement rules (§11.2, step 3). Sizes are A (decided at the P6 review).

/** The loaded plan of a stated file (tags, access, circulation, derived targets), once per stated object. */
const loadedCache = new WeakMap<object, Plan | null>();
function loaded(s: Stated): Plan | null {
  if (loadedCache.has(s)) return loadedCache.get(s)!;
  const r = loadPlan(structuredClone(s));
  const P = Array.isArray(r) ? null : (r as Plan);
  loadedCache.set(s, P);
  return P;
}
const EPS_M = (s: Stated) => s.epsilon_m ?? 0.01;
/** The collinear overlaps of segment [a, b] with the edges of polygon q, as [t0, t1] along a→b (merged). */
function overlapsOn(a: Pt, b: Pt, q: Pt[], eps: number): [number, number][] {
  const L = dist(a, b); if (!L) return [];
  const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
  const off = (p: Pt) => Math.abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux), along = (p: Pt) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
  const out: [number, number][] = [];
  for (const [c, d] of polygonEdges(q)) {
    if (off(c) > eps || off(d) > eps) continue;
    const lo = Math.max(0, Math.min(along(c), along(d))), hi = Math.min(L, Math.max(along(c), along(d)));
    if (hi - lo > eps) out.push([lo, hi]);
  }
  out.sort((x, y) => x[0] - y[0]);
  const m: [number, number][] = [];
  for (const iv of out) { const last = m[m.length - 1]; if (last && iv[0] <= last[1] + eps) last[1] = Math.max(last[1], iv[1]); else m.push([...iv]); }
  return m;
}
const loadedRoom = (P: Plan | null, id: string) => P?.rooms.find((r) => r.id === id);
const isCirc = (s: Stated, P: Plan | null, q: any) => loadedRoom(P, q.id)?.is_circulation ?? isCirculation(s, q);
const tagIn = (s: Stated, P: Plan | null, q: any): ProgrammeTag => (loadedRoom(P, q.id)?.tag ?? tagOf(s, q)) as ProgrammeTag;

/**
 * add-opening (§11.2; was add-door): room R. Kind from the library space record: a door 0.9 m for `enclosed` programmes,
 * else an opening 1.2 m. Edge: the largest `ctx.edgeTraffic`, else the edge with the longest stretch shared with a
 * circulation room (ties: lower index). Centre (owner 2026-10-29, add-opening at the crossing points): the mean
 * `ctx.edgeCrossing[k].sum ÷ count` on the chosen edge k → limited to the stretch → Clamp; the stretch midpoint when
 * `edgeCrossing` is absent, its entry k is missing or null, or count is 0. Nothing is rounded. Clamp: the ends ≥ 0.5 m
 * from the stretch ends and ≥ 1.0 m from any existing threshold on that wall, at the smallest shift (ties: the lower
 * position along the edge). No fit: no edit, W_PLACEMENT.
 */
function addOpening(s: Stated, p: { room: string; id: string; polygon?: Pt[]; level?: string; tag?: ProgrammeTag }, ctx: PlacementCtx, warn: (w: string) => void): PlanEdit[] {
  const r = s.rooms.find((x) => x.id === p.room);
  if (!r && !p.polygon) throw new Error(`add-opening: no room ${p.room}`);
  const P = loaded(s), eps = EPS_M(s);
  const poly = (p.polygon ?? r.polygon) as Pt[], level = p.level ?? r.level, tag = p.tag ?? tagIn(s, P, r);
  const enclosed = enclosedTags(LIBRARY).has(tag), w = enclosed ? DOOR_W_M : OPENING_W_M;
  const es = polygonEdges(poly);
  const stretches = es.map(([a, b]) => {
    const ivs = s.rooms.filter((q) => q.id !== p.room && q.level === level && isCirc(s, P, q)).flatMap((q) => overlapsOn(a, b, q.polygon, eps));
    ivs.sort((x, y) => x[0] - y[0]);
    const m: [number, number][] = [];
    for (const iv of ivs) { const last = m[m.length - 1]; if (last && iv[0] <= last[1] + eps) last[1] = Math.max(last[1], iv[1]); else m.push([...iv]); }
    return m.reduce<[number, number] | null>((best, iv) => (!best || iv[1] - iv[0] > best[1] - best[0] + 1e-12 ? iv : best), null);
  });
  let k = -1;
  const traffic = ctx.edgeTraffic;
  if (Array.isArray(traffic) && traffic.length) {
    traffic.forEach((v, i) => { if (i < es.length && (k < 0 || v > traffic[k])) k = i; });
  } else {
    stretches.forEach((st, i) => { if (st && (k < 0 || !stretches[k] || st[1] - st[0] > stretches[k]![1] - stretches[k]![0] + 1e-12)) k = i; });
  }
  if (k < 0) { warn(`W_PLACEMENT add-opening rooms/${p.room}: no edge shared with a circulation room`); return []; }
  const [a, b] = es[k], L = dist(a, b), u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const [lo, hi] = stretches[k] ?? [0, L];
  const cross = Array.isArray(ctx.edgeCrossing) ? ctx.edgeCrossing[k] : undefined;
  const want = cross && cross.count > 0 ? Math.min(Math.max(cross.sum / cross.count, lo), hi) : (lo + hi) / 2;
  // Feasible centres: inside the end clamps, outside 1.0 m of every threshold on this wall line.
  let feas: [number, number][] = [[lo + 0.5 + w / 2, hi - 0.5 - w / 2]];
  const along = (q: Pt) => (q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1], off = (q: Pt) => Math.abs((q[0] - a[0]) * u[1] - (q[1] - a[1]) * u[0]);
  for (const d of s.doors) {
    if (d.level !== level || !Array.isArray(d.segment)) continue;
    const [c0, c1] = d.segment as [Pt, Pt];
    if (off(c0) > eps || off(c1) > eps) continue;
    const t0 = Math.min(along(c0), along(c1)), t1 = Math.max(along(c0), along(c1));
    const x0 = t0 - 1.0 - w / 2, x1 = t1 + 1.0 + w / 2;
    feas = feas.flatMap(([f0, f1]): [number, number][] => (x1 <= f0 || x0 >= f1 ? [[f0, f1]] : [...(x0 > f0 ? [[f0, x0] as [number, number]] : []), ...(x1 < f1 ? [[x1, f1] as [number, number]] : [])]));
  }
  feas = feas.filter(([f0, f1]) => f1 >= f0 - 1e-12);
  if (!feas.length) { warn(`W_PLACEMENT add-opening rooms/${p.room}: a ${w} m ${enclosed ? 'door' : 'opening'} does not fit the stretch`); return []; }
  let c = NaN, best = Infinity;
  for (const [f0, f1] of feas) { const x = Math.min(Math.max(want, f0), f1), dd = Math.abs(x - want); if (dd < best - 1e-12) { best = dd; c = x; } }
  const seg: [Pt, Pt] = [[a[0] + u[0] * (c - w / 2), a[1] + u[1] * (c - w / 2)], [a[0] + u[0] * (c + w / 2), a[1] + u[1] * (c + w / 2)]];
  return [{ op: 'add', kind: 'door', entity: { id: p.id, level, segment: seg, ...(enclosed ? {} : { kind: 'opening' }) } } as PlanEdit];
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);
/**
 * add-places (§11.2): room R; N places (default 3). Host: the non-circulation room joined to R by a passable threshold that
 * admits the same groups as R, with the longest shared boundary (ties: lower id); none → R itself. Points: a 0.8 m grid
 * with rows parallel to the shared edge, the first row 0.8 m from it, columns on the stretch midpoint ± 0.8 k; inside the
 * host inset 0.6 m; ≥ 0.8 m from blocking elements and existing targets. Order: distance to the shared edge, distance along
 * the edge from the midpoint, x, y. The first N become shared seat targets; fewer → W_TARGETS.
 */
function addPlaces(s: Stated, p: { room: string; N?: number; ids?: string[] }, warn: (w: string) => void): PlanEdit[] {
  const r = s.rooms.find((x) => x.id === p.room);
  if (!r) throw new Error(`add-places: no room ${p.room}`);
  const P = loaded(s), eps = EPS_M(s), N = p.N ?? 3;
  const R = loadedRoom(P, r.id);
  const gR = R ? roomGroups(R) : [];
  let host: any = null, hostLen = -1;
  for (const q of s.rooms) {
    if (q.id === r.id || q.level !== r.level || isCirc(s, P, q)) continue;
    const Q = loadedRoom(P, q.id);
    if (!Q || !R || !sameSet(roomGroups(Q), gR)) continue;
    const joined = (P?.doors ?? []).some((d) => isPassable(d) && d.rooms.includes(r.id) && d.rooms.includes(q.id));
    if (!joined) continue;
    const len = sharedBoundary(r.polygon, q.polygon, eps);
    if (len > hostLen + 1e-12 || (Math.abs(len - hostLen) <= 1e-12 && host && q.id < host.id)) { host = q; hostLen = len; }
  }
  host ??= r;
  // The shared edge: the longest collinear stretch between R and the host (R itself: R's longest edge, A).
  let A: Pt | null = null, B: Pt | null = null;
  if (host !== r) {
    let bestL = -1;
    for (const [a, b] of polygonEdges(host.polygon as Pt[])) for (const [t0, t1] of overlapsOn(a, b, r.polygon, eps)) {
      if (t1 - t0 > bestL + 1e-12) { const L = dist(a, b), u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; A = [a[0] + u[0] * t0, a[1] + u[1] * t0]; B = [a[0] + u[0] * t1, a[1] + u[1] * t1]; bestL = t1 - t0; }
    }
  }
  if (!A || !B) { const e = polygonEdges(host.polygon as Pt[]).reduce((x, y) => (dist(y[0], y[1]) > dist(x[0], x[1]) ? y : x)); A = e[0]; B = e[1]; }
  const L = dist(A, B), u: Pt = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], mid: Pt = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
  let n: Pt = [-u[1], u[0]];
  if (!pointInPolygon([mid[0] + n[0] * 0.05, mid[1] + n[1] * 0.05], host.polygon)) n = [-n[0], -n[1]];
  const hp = host.polygon as Pt[], xs = hp.map((q) => q[0]), ys = hp.map((q) => q[1]);
  const reach = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 1;
  const G = 0.8, K = Math.ceil(reach / G);
  const els = (P?.obstacles ?? []).filter((o) => o.level === host.level && isBlocking(o));
  const tgs = (P?.targets ?? s.targets).filter((t: any) => t.level === host.level);
  const elDist = (q: Pt, o: any) => (o.polygon ? (pointInPolygon(q, o.polygon) ? 0 : Math.min(...polygonEdges(o.polygon).map((e) => distPointSeg(q, e)))) : distPointSeg(q, o.segment));
  const cands: { q: Pt; row: number; along: number }[] = [];
  for (let j = 1; j <= K; j++) for (let k = -K; k <= K; k++) {
    const q: Pt = [mid[0] + u[0] * G * k + n[0] * G * j, mid[1] + u[1] * G * k + n[1] * G * j];
    const rq: Pt = [Math.round(q[0] * 1e9) / 1e9, Math.round(q[1] * 1e9) / 1e9];
    if (!pointInPolygon(rq, hp) || polygonEdges(hp).some((e) => distPointSeg(rq, e) < 0.6 - 1e-9)) continue;
    if (els.some((o) => elDist(rq, o) < G - 1e-9) || tgs.some((t: any) => dist(rq, t.point) < G - 1e-9)) continue;
    cands.push({ q: rq, row: G * j, along: Math.abs(G * k) });
  }
  cands.sort((x, y) => x.row - y.row || x.along - y.along || x.q[0] - y.q[0] || x.q[1] - y.q[1]);
  const pts = cands.slice(0, N);
  if (pts.length < N) warn(`W_TARGETS add-places rooms/${p.room}: ${pts.length} of ${N} places fit in ${host.id}`);
  const ids = p.ids ?? [];
  return pts.map((c, i) => ({ op: 'add', kind: 'target', entity: { id: ids[i] ?? `${p.room}-p${i + 1}`, level: host.level, point: c.q, type: 'seat', assignment: 'shared' } } as PlanEdit));
}

/** Area of `poly` on the side {x : (x − o)·d ≥ 0} (d unit), and that part's polygon (Sutherland–Hodgman, one plane). */
function halfPlane(poly: Pt[], o: Pt, d: Pt): Pt[] {
  const inside = (q: Pt) => (q[0] - o[0]) * d[0] + (q[1] - o[1]) * d[1] >= 0;
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ia = inside(a), ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) {
      const sa = (a[0] - o[0]) * d[0] + (a[1] - o[1]) * d[1], sb = (b[0] - o[0]) * d[0] + (b[1] - o[1]) * d[1], t = sa / (sa - sb);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return out;
}
/** Long-axis unit vector of the §11.4.3 minimum-area bounding rectangle (ties: the lower edge index). */
function longAxis(poly: Pt[]): Pt {
  let best: Pt = [1, 0], bestA = Infinity;
  for (const [a, b] of polygonEdges(poly)) {
    const L = dist(a, b); if (!L) continue;
    const u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], v: Pt = [-u[1], u[0]];
    const pu = poly.map((q) => q[0] * u[0] + q[1] * u[1]), pv = poly.map((q) => q[0] * v[0] + q[1] * v[1]);
    const du = Math.max(...pu) - Math.min(...pu), dv = Math.max(...pv) - Math.min(...pv), Ar = du * dv;
    if (Ar < bestA - 1e-9) { bestA = Ar; best = du >= dv ? u : v; }
  }
  // A canonical sign: x first, then y positive.
  return best[0] < -1e-12 || (Math.abs(best[0]) <= 1e-12 && best[1] < 0) ? [-best[0], -best[1]] : best;
}
/** The anchor targets of the populations whose library activities go to `tag`, on `level` when any (§11.2 users' centroid). */
function usersCentroid(P: Plan | null, tag: ProgrammeTag, level: string): Pt | null {
  if (!P) return null;
  const anchorTags = new Set<string>();
  for (const e of LIBRARY.entries) {
    if (!e.when.activities.some((a) => a.to === tag)) continue;
    for (const pop of e.who.populations) for (const t of pop.anchor_tags) if (TAG_DEFAULTS[t as ProgrammeTag]?.role === 'anchor') anchorTags.add(t);
  }
  const anchorRooms = (pred: (t: string) => boolean) => new Set(P.rooms.filter((r) => pred(r.tag)).map((r) => r.id));
  const pick = (rooms: Set<string>) => { const ts = P.targets.filter((t) => rooms.has(t.room)); const onL = ts.filter((t) => t.level === level); return onL.length ? onL : []; };
  let ts = anchorTags.size ? pick(anchorRooms((t) => anchorTags.has(t))) : [];
  if (!ts.length) ts = pick(anchorRooms((t) => TAG_DEFAULTS[t as ProgrammeTag]?.role === 'anchor'));
  if (!ts.length) return null;
  return [ts.reduce((a, t) => a + t.point[0], 0) / ts.length, ts.reduce((a, t) => a + t.point[1], 0) / ts.length];
}

/**
 * split-space (§11.2; was split-largest-meeting): room R, capacity c. Line perpendicular to the frame's long axis, where the
 * part toward the users' centroid has area fraction ⌈c/2⌉ ÷ c (bisection). The new part `<R>-b` gets R's tag and ⌈c/2⌉;
 * R keeps ⌊c/2⌋. Then add-opening on the new part (geometry fallback), else onto R when the new part has no circulation edge.
 */
function splitSpace(s: Stated, p: { room: string; capacity?: number; door_id?: string; id?: string }, warn: (w: string) => void): PlanEdit[] {
  const r = s.rooms.find((x) => x.id === p.room);
  if (!r) throw new Error(`split-space: no room ${p.room}`);
  const P = loaded(s), tag = tagIn(s, P, r), poly = r.polygon as Pt[];
  const c = p.capacity ?? capacityOf(s, r), big = Math.ceil(c / 2), small = Math.floor(c / 2), f = c > 0 ? big / c : 0.5;
  const U = longAxis(poly), C0 = centroid(poly), users = usersCentroid(P, tag, r.level) ?? C0;
  const sign = (users[0] - C0[0]) * U[0] + (users[1] - C0[1]) * U[1] < 0 ? -1 : 1;
  const d: Pt = [U[0] * sign, U[1] * sign]; // toward the users
  const proj = poly.map((q) => q[0] * d[0] + q[1] * d[1]), total = polygonArea(poly);
  let lo = Math.min(...proj), hi = Math.max(...proj);
  const areaBeyond = (t: number) => { const part = halfPlane(poly, [d[0] * t, d[1] * t], d); return part.length >= 3 ? polygonArea(part) : 0; };
  for (let i = 0; i < 200 && hi - lo > 1e-12; i++) { const m = (lo + hi) / 2; if (areaBeyond(m) > f * total) lo = m; else hi = m; }
  const t = (lo + hi) / 2, o: Pt = [d[0] * t, d[1] * t];
  // The chord: the line's crossings with R's boundary (the two extreme ones on a concave room, A).
  const V: Pt = [-d[1], d[0]];
  const hits: Pt[] = [];
  for (const [a, b] of polygonEdges(poly)) {
    const sa = (a[0] - o[0]) * d[0] + (a[1] - o[1]) * d[1], sb = (b[0] - o[0]) * d[0] + (b[1] - o[1]) * d[1];
    if ((sa > 0 && sb > 0) || (sa < 0 && sb < 0) || sa === sb) continue;
    const k = sa / (sa - sb);
    hits.push([a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])]);
  }
  if (hits.length < 2) throw new Error(`split-space: no chord across rooms/${r.id}`);
  hits.sort((x, y) => (x[0] * V[0] + x[1] * V[1]) - (y[0] * V[0] + y[1] * V[1]));
  const snap = (q: Pt): Pt => [Math.round(q[0] * 1e9) / 1e9, Math.round(q[1] * 1e9) / 1e9];
  // Direct the line so the new part (toward the users, +d) lies on its left: left normal of (q1 − q0) = +d.
  const h0 = snap(hits[0]), h1 = snap(hits[hits.length - 1]);
  const dir: Pt = [h1[0] - h0[0], h1[1] - h0[1]], left: Pt = [-dir[1], dir[0]];
  const line: [Pt, Pt] = left[0] * d[0] + left[1] * d[1] > 0 ? [h0, h1] : [h1, h0];
  const newId = p.id ?? `${r.id}-b`;
  const out: PlanEdit[] = [
    { op: 'split', kind: 'room', id: r.id, line, room: { id: newId, tag, capacity: big } } as PlanEdit,
    { op: 'modify', kind: 'room', id: r.id, set: { capacity: small } },
  ];
  const doorId = p.door_id ?? `${newId}-d`;
  const part = halfPlane(poly, o, d).map(snap), rest = halfPlane(poly, o, [-d[0], -d[1]]).map(snap);
  const quiet: unknown[] = [];
  let door = addOpening(s, { room: newId, id: doorId, polygon: part, level: r.level, tag }, {}, (w) => quiet.push(w));
  if (!door.length) door = addOpening({ ...s, rooms: s.rooms.map((q) => (q.id === r.id ? { ...q, polygon: rest } : q)) }, { room: r.id, id: doorId, polygon: rest, level: r.level, tag }, {}, warn);
  return [...out, ...door];
}

/** Residential add-amenity sizes (§11.2 table, A): w along the wall × d into the parent, capacity. */
export const ADD_AMENITY_RES: Partial<Record<ProgrammeTag, { label: string; w: number; d: number; capacity: number }>> = {
  'parcel-room': { label: 'Parcel Room', w: 3.0, d: 4.0, capacity: 2 },
  laundry: { label: 'Laundry', w: 3.0, d: 4.0, capacity: 2 },
  'garbage-room': { label: 'Garbage Room', w: 2.4, d: 3.0, capacity: 1 },
  'bike-room': { label: 'Bike Room', w: 3.0, d: 6.0, capacity: 2 },
  amenity: { label: 'Amenity', w: 6.0, d: 8.0, capacity: 20 },
};
/** An office add-amenity of a programme without an ADD_ROOM row (A): a small room of the tag. */
const OFFICE_FALLBACK = { w: 2.4, d: 3.0, capacity: 1 };
const PARENT_TAGS = new Set<string>(['storage', 'other', 'amenity']);
/**
 * add-amenity(X) (§11.2; generalises add-room). Office X: ADD_ROOM verbatim (an add-room at the pin). Residential X: carve
 * the library size from the storage, other or amenity room on the level nearest the users' centroid, against its wall
 * nearest that centroid, centred on the centroid's projection; door 0.9 m on the new room's edge facing the parent. No
 * such room: [] (the move is new-plan).
 */
function addAmenity(s: Stated, p: { programme: ProgrammeTag; level: string; pin?: Pt; label?: string; id: string; door_id: string; w?: number; d?: number; capacity?: number }): PlanEdit[] {
  const X = p.programme, res = ADD_AMENITY_RES[X];
  if (!res) {
    const d = ADD_ROOM_DEFAULTS[X as keyof typeof ADD_ROOM_DEFAULTS] ?? { label: X, ...OFFICE_FALLBACK };
    if (!p.pin) throw new Error(`add-amenity: an office programme ${X} needs a pin`);
    return expandTemplate('add-room', s, { level: p.level, pin: p.pin, tag: X, label: p.label ?? d.label, w: p.w ?? d.w, d: p.d ?? d.d, capacity: p.capacity ?? d.capacity, id: p.id, door_id: p.door_id });
  }
  const P = loaded(s), users = usersCentroid(P, X, p.level);
  const parents = s.rooms.filter((q) => q.level === p.level && PARENT_TAGS.has(tagIn(s, P, q)));
  if (!parents.length) return []; // new-plan
  const c = users ?? centroid(parents[0].polygon);
  const dPoly = (q: any) => (pointInPolygon(c, q.polygon) ? 0 : Math.min(...polygonEdges(q.polygon).map((e) => distPointSeg(c, e))));
  const from = parents.reduce((b, q) => { const x = dPoly(q), y = dPoly(b); return x < y - 1e-12 || (Math.abs(x - y) <= 1e-12 && q.id < b.id) ? q : b; });
  const es = polygonEdges(from.polygon as Pt[]);
  const k = es.reduce((bi, e, i) => (distPointSeg(c, e) < distPointSeg(c, es[bi]) - 1e-12 ? i : bi), 0);
  const w = p.w ?? res.w, dd = p.d ?? res.d, cap = p.capacity ?? res.capacity;
  const [a, b] = es[k], L = dist(a, b), u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], inw: Pt = [-u[1], u[0]];
  let t = (c[0] - a[0]) * u[0] + (c[1] - a[1]) * u[1];
  if (L >= w) t = Math.min(Math.max(t, w / 2), L - w / 2);
  const m: Pt = [a[0] + t * u[0], a[1] + t * u[1]], h = w / 2;
  const p0: Pt = [m[0] - u[0] * h, m[1] - u[1] * h], p1: Pt = [m[0] + u[0] * h, m[1] + u[1] * h];
  const p2: Pt = [p1[0] + inw[0] * dd, p1[1] + inw[1] * dd], p3: Pt = [p0[0] + inw[0] * dd, p0[1] + inw[1] * dd];
  const snap = (q: Pt): Pt => [Math.round(q[0] * 1e9) / 1e9, Math.round(q[1] * 1e9) / 1e9];
  const polygon = [p0, p1, p2, p3].map(snap), dm: Pt = [(p2[0] + p3[0]) / 2, (p2[1] + p3[1]) / 2], dh = DOOR_W_M / 2;
  const out: PlanEdit[] = [];
  for (const o of s.obstacles) {
    if (o.level !== p.level) continue;
    const hit = o.polygon ? overlapArea(o.polygon, polygon) > 0 || o.polygon.some((v: Pt) => pointInPolygon(v, polygon)) : o.segment ? o.segment.some((v: Pt) => pointInPolygon(v, polygon)) : false;
    if (hit) out.push({ op: 'remove', id: o.id } as unknown as PlanEdit);
  }
  out.push({ op: 'carve', kind: 'room', from: from.id, room: { id: p.id, level: p.level, label: p.label ?? res.label, tag: X, capacity: cap, polygon } });
  out.push({ op: 'add', kind: 'door', entity: { id: p.door_id, level: p.level, segment: [snap([dm[0] - u[0] * dh, dm[1] - u[1] * dh]), snap([dm[0] + u[0] * dh, dm[1] + u[1] * dh])] } });
  return out;
}
