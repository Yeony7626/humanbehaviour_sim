// Preloaded moves (spec §11.2 "Preloaded moves"; owner 2026-10-22, tier 2). A template is a pure function
// (stated plan, params) → Edit[]; "Test this →" on a diagnosis move expands its template on the open plan's stated file
// and preloads the list in the What-if, where the user adjusts the parameters before running. The expanded list is what
// is hashed (variant_hash) and run; the parameters are not hashed (they ride in the variant record's `origin`).
// Defaults are A (decided at the P6 human gate). Every placement choice the spec leaves open is an explicit parameter.
//
// Not built here (owner question open, decisions.md row "Tier-2 gate-author commit db40ec1 recorded"): add-door,
// add-places, split-largest-meeting and grow-room on a room whose targets are not stated. Their moves keep the manual
// note and open the Plan tools instead.
import {
  TAG_DEFAULTS, distPointSeg, isBlocking, matchLabel, overlapArea, pointInPolygon, polygonArea, polygonEdges,
  type PlanEdit, type ProgrammeTag, type Pt,
} from '@behavior-sim/sim-core';
import type { MoveAction } from '../app/diagnosis/derive';

export type TemplateName = 'grow-room' | 'add-room' | 'widen-door' | 'merge-rooms' | 'add-service-point' | 'clear-walkway';
export const TEMPLATES: readonly TemplateName[] = ['grow-room', 'add-room', 'widen-door', 'merge-rooms', 'add-service-point', 'clear-walkway'];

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
/** Whether grow-room is available for a room: v1 builds it only when the room's targets are stated (owner question). */
export const growRoomAvailable = (s: Stated, roomId: string) => { const r = s.rooms.find((x) => x.id === roomId); return !!r && statedTargetsIn(s, r).length > 0; };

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

/** Expand a template on a stated plan (never modified). Throws on a template v1 does not build or a missing entity. */
export function expandTemplate(template: string, stated: unknown, params: object): PlanEdit[] {
  const s = stated as Stated, p = params as any;
  switch (template as TemplateName) {
    case 'grow-room': {
      const r = s.rooms.find((x) => x.id === p.room);
      if (!r) throw new Error(`grow-room: no room ${p.room}`);
      const st = statedTargetsIn(s, r);
      if (!st.length) throw new Error(`grow-room: rooms/${r.id} has no stated targets — growing it with derived seats is an open owner question; use the Plan tools`);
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
