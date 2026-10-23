// Plan edits on the stated file (spec §1.3 rule 12, §11.2 "Plan edits", "Apply order and derived rules", "Validation";
// owner 2026-10-22, tier 2). A plan edit is applied to the plan **as stated** (the JSON the user opened), never to the
// loaded Plan, which cannot tell a stated field from a derived one. `applyEditsStated` returns the edited stated file;
// `applyVariant` (variant.ts) loads it, so the applied plan equals `loadPlan` of its exported bytes by construction.
//
// Order: edits in order (ids, ops, geometry ops) → derived rules 1–4 → validation (geometry, overlap, doors, references,
// reachability) → `loadPlan` (rule 5; its errors pass through). The two dropped lists (rules 3–4) are returned beside
// the file, never in it (a fresh load of the exported bytes cannot know them, and plan.hash covers `warnings`).
import {
  centroid, dist, distPointSeg, edges, isSimplePolygon, overlapArea, pointInPolygon, polygonDifference, polygonUnion,
  properCrossing, segOnSeg, sharedBoundary, signedArea, splitPolygon, type Pt, type Seg,
} from '../geom';
import { canonicalJson } from '../hash';
import { loadPlan } from './loader';
import { AUTO_TARGET_TAGS, TAG_DEFAULTS, type LoaderError, type ProgrammeTag } from './schema';
import { matchLabel } from './synonyms';
import { isGrade, isPassable } from './thresholds';
import { applyElementEdit, type ElementEdit } from './elementEdits';

/** Room fields a room `modify` may set or unset (§11.2 table); never polygon, level, id. */
export const ROOM_SETTABLE = ['label', 'tag', 'capacity', 'access', 'is_circulation', 'bookable', 'unit', 'density_m2_per_person', 'ceiling_m2_per_person'] as const;
/** Door fields a door `modify` may set (§11.2): segment (widen / move along its wall), swing, leaf_into_path, access_controlled;
 *  (owner 2026-10-22, D1–D10, step 1) also the threshold `kind` and its kind-only fields, with `unset` for fields the new
 *  kind forbids (the loader's E_THRESHOLD_FIELD catches the rest). */
export const DOOR_SETTABLE = ['segment', 'swing', 'leaf_into_path', 'access_controlled', 'kind', 'see_through', 'band_m', 'transmission', 'height_m', 'rise_m', 'length_m', 'speed_factor'] as const;
/** Count-line fields a `count_line` modify may set (§11.2, step 1). */
export const COUNT_LINE_SETTABLE = ['segment', 'name'] as const;

export type EntityKind = 'door' | 'target' | 'zone' | 'service_point' | 'count_line';
/** A plan edit (§11.2): every plan op carries `kind`; an edit without `kind` is an element op. */
export type PlanEdit =
  | { op: 'modify'; kind: 'room'; id: string; set?: Record<string, unknown>; unset?: string[] }
  | { op: 'move_edge'; kind: 'room'; id: string; edge: number; offset_m: number }
  | { op: 'carve'; kind: 'room'; from: string; room: Record<string, any> }
  | { op: 'split'; kind: 'room'; id: string; line: [Pt, Pt]; room: Record<string, any> }
  | { op: 'merge'; kind: 'room'; ids: [string, string] }
  | { op: 'regenerate_targets'; kind: 'room'; id: string; capacity?: number }
  | { op: 'add'; kind: EntityKind; entity: Record<string, any> }
  | { op: 'remove'; kind: EntityKind; id: string }
  | { op: 'modify'; kind: EntityKind; id: string; set?: Record<string, unknown>; unset?: string[] };
export type AnyEdit = PlanEdit | ElementEdit;

/** An edit that is a plan edit (carries `kind`), as opposed to an element op. */
export const isPlanEdit = (e: unknown): e is PlanEdit => !!e && typeof e === 'object' && (e as { kind?: unknown }).kind !== undefined;

export interface Dropped { targets: string[]; zones: string[] }
export interface PlanEditResult { stated: any; dropped: Dropped }

const ARRAY_OF: Record<EntityKind, 'doors' | 'targets' | 'zones' | 'service_points' | 'count_lines'> = { door: 'doors', target: 'targets', zone: 'zones', service_point: 'service_points', count_line: 'count_lines' };
const isPt = (p: any): p is Pt => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const isPoly = (p: any): p is Pt[] => Array.isArray(p) && p.length >= 3 && p.every(isPt);
const isSeg = (s: any): s is Seg => Array.isArray(s) && s.length === 2 && s.every(isPt);
const samePoly = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);

/** The tag a stated room resolves to (stated tag, else its label's synonym, else "other"; §1.3 rule 9). */
function tagOf(r: any, synonyms: Record<string, ProgrammeTag> | undefined): ProgrammeTag {
  return (r.tag ?? (typeof r.label === 'string' ? matchLabel(r.label, synonyms) : undefined) ?? 'other') as ProgrammeTag;
}
const roomAt = (doc: any, level: string, p: Pt) => doc.rooms.find((r: any) => r.level === level && isPoly(r.polygon) && pointInPolygon(p, r.polygon));

/**
 * `move_edge` (§11.2): edge i = vertices i → i+1 of the stated polygon; both ends move by offset × the outward unit
 * normal. A room of the level with an edge collinear with edge i and overlapping it by > ε gets vertices inserted at
 * edge i's end points (where it has none) and its overlapping part moves the same way; doors on edge i translate.
 * Returns the ids of the rooms whose polygons it changed and of the doors it moved.
 */
function moveEdge(doc: any, r: any, i: number, offset: number, eps: number): { rooms: string[]; doors: string[] } {
  const P: Pt[] = r.polygon, a = P[i], b = P[(i + 1) % P.length], L = dist(a, b);
  const nrm: Pt = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L];
  const mv = (p: Pt): Pt => [p[0] + offset * nrm[0], p[1] + offset * nrm[1]];
  const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
  const onLine = (p: Pt) => Math.abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux) <= eps;
  const along = (p: Pt) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
  const onEdge = (p: Pt) => onLine(p) && distPointSeg(p, [a, b]) <= eps;
  const rooms: string[] = [], doors: string[] = [];
  // Neighbours first, on the unmoved geometry.
  for (const q of doc.rooms) {
    if (q === r || q.level !== r.level || !isPoly(q.polygon)) continue;
    const Q: Pt[] = q.polygon, n = Q.length;
    const shared = new Set<number>();
    for (let k = 0; k < n; k++) {
      const c = Q[k], d = Q[(k + 1) % n];
      if (!onLine(c) || !onLine(d)) continue;
      const lo = Math.max(0, Math.min(along(c), along(d))), hi = Math.min(L, Math.max(along(c), along(d)));
      if (hi - lo > eps) shared.add(k);
    }
    if (!shared.size) continue;
    const out: Pt[] = [];
    for (let k = 0; k < n; k++) {
      const c = Q[k], d = Q[(k + 1) % n];
      let inside = onEdge(c) && (shared.has(k) || shared.has((k + n - 1) % n));
      out.push(inside ? mv(c) : c);
      if (!shared.has(k)) continue;
      // Edge i's end points strictly inside this neighbour edge: inserted twice (fixed and moved), in walk order.
      const ends = [a, b].filter((p) => distPointSeg(p, [c, d]) <= eps && dist(p, c) > eps && dist(p, d) > eps).sort((p, s) => dist(c, p) - dist(c, s));
      for (const p of ends) {
        if (inside) out.push(mv(p), p); else out.push(p, mv(p));
        inside = !inside;
      }
    }
    const poly = out.filter((p, k) => dist(p, out[(k + out.length - 1) % out.length]) > 1e-12);
    if (!samePoly(poly, Q)) { q.polygon = poly; rooms.push(q.id); }
  }
  for (const d of doc.doors) if (d.level === r.level && isSeg(d.segment) && segOnSeg(d.segment, [a, b], eps)) { d.segment = [mv(d.segment[0]), mv(d.segment[1])]; doors.push(d.id); }
  P[i] = mv(a);
  P[(i + 1) % P.length] = mv(b);
  rooms.push(r.id);
  return { rooms, doors };
}

/** `inner` lies inside `outer` (every vertex and edge midpoint inside or on its boundary, no proper edge crossing). */
function liesInside(inner: Pt[], outer: Pt[], eps: number): boolean {
  const onB = (p: Pt) => edges(outer).some((s) => distPointSeg(p, s) <= eps);
  const pts = [...inner, ...edges(inner).map(([p, q]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as Pt)];
  if (!pts.every((p) => onB(p) || pointInPolygon(p, outer))) return false;
  return edges(inner).every(([p, q]) => edges(outer).every(([s, t]) => !properCrossing(p, q, s, t)));
}

/** Room ids reachable on the room graph from an entrance door, the outside (ground level) or a vertical-link stop. */
function reachableRooms(doc: any, eps: number): Set<string> {
  // Grade levels and passable thresholds (owner 2026-10-22, D1–D10, step 1; identical for every plan before it).
  const grade = new Set<string>(doc.levels.filter((l: any) => isGrade(l)).map((l: any) => l.id));
  const adj = new Map<string, Set<string>>();
  const link = (x: string, y: string) => {
    if (!adj.has(x)) adj.set(x, new Set());
    if (!adj.has(y)) adj.set(y, new Set());
    adj.get(x)!.add(y); adj.get(y)!.add(x);
  };
  const ids = new Set<string>(doc.rooms.map((r: any) => r.id));
  for (const d of doc.doors) {
    if (!isPassable(d)) continue; // glazed and half are not graph edges (§1.2)
    let on: string[];
    if (Array.isArray(d.rooms) && d.rooms.length === 2) on = d.rooms.filter((x: string) => x === 'outside' || ids.has(x));
    else {
      on = isSeg(d.segment) ? doc.rooms.filter((r: any) => r.level === d.level && isPoly(r.polygon) && edges(r.polygon).some((e) => segOnSeg(d.segment, e, eps))).map((r: any) => r.id) : [];
      if (on.length === 1 && grade.has(d.level)) on.push('outside');
    }
    if (on.length === 2) link(on[0], on[1]);
  }
  const seen = new Set<string>(['outside']), queue = ['outside'];
  for (const v of doc.vertical_links)
    for (const s of v.stops ?? []) {
      const r = isPt(s.point) ? roomAt(doc, s.level, s.point) : undefined;
      if (r && !seen.has(r.id)) { seen.add(r.id); queue.push(r.id); }
    }
  while (queue.length) {
    const x = queue.shift()!;
    for (const y of adj.get(x) ?? []) if (!seen.has(y)) { seen.add(y); queue.push(y); }
  }
  return seen;
}

/**
 * Apply plan edits (and element ops) to a stated plan file, in order, then the derived rules and the validation of
 * §11.2. Returns the edited stated file (canonical JSON form: an object whose `canonicalJson` is the exported bytes) and
 * the dropped target / zone ids, or the error list. Never modifies `stated`.
 */
export function applyPlanEdits(stated: unknown, edits: readonly AnyEdit[]): PlanEditResult | LoaderError[] {
  if (!stated || typeof stated !== 'object' || Array.isArray(stated)) return [{ code: 'E_VARIANT_STATED', message: 'plan edits need the stated plan file' }];
  if (!Array.isArray(edits)) return [{ code: 'E_VARIANT_EDIT', message: 'edits must be a list' }];
  const doc: any = structuredClone(stated), base: any = structuredClone(stated);
  for (const k of ['levels', 'rooms', 'zones', 'targets', 'obstacles', 'doors', 'entrances', 'service_points', 'vertical_links'])
    if (!Array.isArray(doc[k])) return loadErrors(doc);
  const eps: number = doc.epsilon_m ?? 0.01;
  const syn = doc.synonyms;
  const levels = new Set<string>(doc.levels.map((l: any) => l.id));
  const errs: LoaderError[] = [];
  const err = (code: string, message: string) => { errs.push({ code, message }); };
  const room = (id: unknown) => doc.rooms.find((r: any) => r.id === id);
  const newRooms = new Set<string>(), touchedDoors = new Set<string>();

  edits.forEach((e: any, n) => {
    const w = `edits[${n}]`;
    if (errs.length) return; // later edits may depend on earlier ones: stop at the first error
    if (!e || typeof e !== 'object') return err('E_VARIANT_EDIT', `${w}: not an edit`);
    if (!isPlanEdit(e)) { const x = applyElementEdit(doc.obstacles, levels, e as ElementEdit, w); if (x) errs.push(x); return; }
    if (e.kind === 'room') {
      switch (e.op) {
        case 'modify': {
          const r = room(e.id);
          if (!r) return err('E_VARIANT_ID', `${w}: no room ${e.id}`);
          const keys = [...Object.keys(e.set ?? {}), ...(e.unset ?? [])];
          const bad = keys.filter((k) => !(ROOM_SETTABLE as readonly string[]).includes(k));
          if (bad.length) return err('E_VARIANT_EDIT', `${w}: rooms/${e.id}: a room modify cannot change ${bad.join(', ')}`);
          for (const [k, v] of Object.entries(e.set ?? {})) r[k] = structuredClone(v);
          for (const k of e.unset ?? []) delete r[k];
          return;
        }
        case 'move_edge': {
          const r = room(e.id);
          if (!r) return err('E_VARIANT_ID', `${w}: no room ${e.id}`);
          if (!isPoly(r.polygon) || !Number.isInteger(e.edge) || e.edge < 0 || e.edge >= r.polygon.length || !Number.isFinite(e.offset_m))
            return err('E_VARIANT_EDIT', `${w}: rooms/${e.id}: move_edge needs an edge index 0–${(r.polygon?.length ?? 1) - 1} and a finite offset_m`);
          if (dist(r.polygon[e.edge], r.polygon[(e.edge + 1) % r.polygon.length]) <= 0) return err('E_VARIANT_GEOMETRY', `${w}: rooms/${e.id}: edge ${e.edge} has zero length`);
          const m = moveEdge(doc, r, e.edge, e.offset_m, eps);
          m.doors.forEach((id) => touchedDoors.add(id));
          return;
        }
        case 'carve': {
          const f = room(e.from);
          if (!f) return err('E_VARIANT_ID', `${w}: no room ${e.from}`);
          const nr = structuredClone(e.room);
          if (!nr || typeof nr.id !== 'string' || !isPoly(nr.polygon)) return err('E_VARIANT_EDIT', `${w}: carve needs a room with an id and a polygon`);
          if (room(nr.id)) return err('E_VARIANT_ID', `${w}: room ${nr.id} already in rooms[]`);
          nr.level ??= f.level;
          if (nr.level !== f.level) return err('E_VARIANT_EDIT', `${w}: rooms/${nr.id} must be on the level of ${f.id} (${f.level})`);
          if (!isSimplePolygon(nr.polygon) || signedArea(nr.polygon) <= 0) return err('E_VARIANT_GEOMETRY', `${w}: rooms/${nr.id}: polygon not simple and counter-clockwise`);
          if (!liesInside(nr.polygon, f.polygon, eps)) return err('E_VARIANT_CARVE', `${w}: rooms/${nr.id} does not lie inside rooms/${f.id}`);
          if (sharedBoundary(f.polygon, nr.polygon, eps) <= eps) return err('E_VARIANT_CARVE', `${w}: rooms/${nr.id} shares no wall with rooms/${f.id} (an island needs a hole)`);
          const rest = polygonDifference(f.polygon, nr.polygon, eps);
          if (!rest) return err('E_VARIANT_CARVE', `${w}: rooms/${f.id} − rooms/${nr.id} is not one simple polygon`);
          f.polygon = rest;
          doc.rooms.push(nr);
          newRooms.add(nr.id);
          return;
        }
        case 'split': {
          const r = room(e.id);
          if (!r) return err('E_VARIANT_ID', `${w}: no room ${e.id}`);
          if (!isSeg(e.line) || !e.room || typeof e.room.id !== 'string') return err('E_VARIANT_EDIT', `${w}: split needs a line [[x1,y1],[x2,y2]] and a room with an id`);
          if (room(e.room.id)) return err('E_VARIANT_ID', `${w}: room ${e.room.id} already in rooms[]`);
          if (e.room.polygon !== undefined || (e.room.level !== undefined && e.room.level !== r.level)) return err('E_VARIANT_EDIT', `${w}: the split room takes its polygon and level from rooms/${r.id}`);
          const s = splitPolygon(r.polygon, e.line);
          if ('crossings' in s) return err('E_VARIANT_SPLIT', `${w}: the line crosses rooms/${r.id} ${s.crossings} time(s), not twice`);
          r.polygon = s.right;
          doc.rooms.push({ ...structuredClone(e.room), level: r.level, tag: e.room.tag ?? tagOf(r, syn), polygon: s.left });
          newRooms.add(e.room.id);
          return;
        }
        case 'merge': {
          const [ia, ib] = Array.isArray(e.ids) ? e.ids : [];
          const a = room(ia), b = room(ib);
          if (!a || !b) return err('E_VARIANT_ID', `${w}: no room ${!a ? ia : ib}`);
          if (a === b || a.level !== b.level) return err('E_VARIANT_MERGE', `${w}: rooms/${ia} and rooms/${ib} are not two rooms of one level`);
          if (sharedBoundary(a.polygon, b.polygon, eps) <= eps) return err('E_VARIANT_MERGE', `${w}: rooms/${ia} and rooms/${ib} share no wall`);
          const u = polygonUnion(a.polygon, b.polygon, eps);
          if (!u) return err('E_VARIANT_MERGE', `${w}: rooms/${ia} ∪ rooms/${ib} is not one simple polygon`);
          const ea = edges(a.polygon), eb = edges(b.polygon);
          const joins = (d: any) => d.level === a.level && ((Array.isArray(d.rooms) && d.rooms.includes(ia) && d.rooms.includes(ib))
            || (isSeg(d.segment) && ea.some((s) => segOnSeg(d.segment, s, eps)) && eb.some((s) => segOnSeg(d.segment, s, eps))));
          doc.doors = doc.doors.filter((d: any) => !joins(d));
          a.polygon = u;
          doc.rooms = doc.rooms.filter((r: any) => r !== b);
          return;
        }
        case 'regenerate_targets': {
          const r = room(e.id);
          if (!r) return err('E_VARIANT_ID', `${w}: no room ${e.id}`);
          if (e.capacity !== undefined && !(Number.isInteger(e.capacity) && e.capacity >= 0)) return err('E_VARIANT_EDIT', `${w}: capacity must be an integer ≥ 0`);
          doc.targets = doc.targets.filter((t: any) => !(t.level === r.level && (t.room === r.id || (t.room === undefined && isPt(t.point) && pointInPolygon(t.point, r.polygon)))));
          if (e.capacity !== undefined) r.capacity = e.capacity;
          return;
        }
        default:
          return err('E_VARIANT_EDIT', `${w}: unknown room op ${(e as { op?: unknown }).op}`);
      }
    }
    const arr = ARRAY_OF[e.kind as EntityKind];
    if (!arr) return err('E_VARIANT_EDIT', `${w}: unknown kind ${e.kind} (vertical links, levels and entrances need a new plan)`);
    if (arr === 'count_lines' && doc.count_lines === undefined && e.op === 'add') doc.count_lines = []; // created when absent
    const list: any[] = doc[arr] ?? [];
    switch (e.op) {
      case 'add': {
        const x = e.entity;
        if (!x || typeof x !== 'object' || typeof x.id !== 'string') return err('E_VARIANT_EDIT', `${w}: add needs an entity with an id`);
        if (list.some((y) => y.id === x.id)) return err('E_VARIANT_ID', `${w}: ${arr}/${x.id} already exists`);
        if (!levels.has(x.level)) return err('E_LEVEL', `${w}: ${arr}/${x.id}: level "${x.level}" not in levels[]`);
        list.push(structuredClone(x));
        if (arr === 'doors') touchedDoors.add(x.id);
        return;
      }
      case 'remove': {
        const k = list.findIndex((y) => y.id === e.id);
        if (k < 0) return err('E_VARIANT_ID', `${w}: no ${arr}/${e.id}`);
        list.splice(k, 1);
        return;
      }
      case 'modify': {
        const x = list.find((y) => y.id === e.id);
        if (!x) return err('E_VARIANT_ID', `${w}: no ${arr}/${e.id}`);
        const keys = [...Object.keys(e.set ?? {}), ...(e.unset ?? [])];
        const only = arr === 'doors' ? (DOOR_SETTABLE as readonly string[]) : arr === 'count_lines' ? (COUNT_LINE_SETTABLE as readonly string[]) : null;
        const bad = only ? keys.filter((k) => !only.includes(k) || (k === 'segment' && (e.unset ?? []).includes(k))) : keys.filter((k) => k === 'id' || k === 'level');
        if (bad.length) return err('E_VARIANT_EDIT', `${w}: ${arr}/${e.id}: modify cannot change ${bad.join(', ')}`);
        if (arr === 'doors' && e.set?.segment !== undefined && !isSeg(e.set.segment)) return err('E_VARIANT_EDIT', `${w}: doors/${e.id}: segment must be [[x1,y1],[x2,y2]]`);
        for (const [k, v] of Object.entries(e.set ?? {})) x[k] = structuredClone(v);
        for (const k of e.unset ?? []) delete x[k];
        if (arr === 'doors' && e.set?.segment !== undefined) touchedDoors.add(x.id);
        return;
      }
      default:
        return err('E_VARIANT_EDIT', `${w}: unknown op ${(e as { op?: unknown }).op} for ${arr}`);
    }
  });
  if (errs.length) return errs;

  // ---- Derived rules (§11.2), after all edits, on the stated file ----
  const baseRoom = new Map<string, any>(base.rooms.map((r: any) => [r.id, r]));
  // Rule 1: a room whose polygon changed loses its stated area_m2 (capacity and density stay as stated).
  const changed = new Set<string>();
  for (const r of doc.rooms) {
    const b = baseRoom.get(r.id);
    if (!b) { changed.add(r.id); continue; }
    if (!samePoly(r.polygon, b.polygon)) { changed.add(r.id); delete r.area_m2; }
  }
  for (const b of base.rooms) if (!room(b.id)) changed.add(b.id); // merged away
  // Rule 2: a door on an edge of a changed room loses its stated rooms; a door whose segment changed loses width_m.
  const changedEdges: { level: string; s: Seg }[] = [];
  for (const id of changed)
    for (const r of [room(id), baseRoom.get(id)]) if (r && isPoly(r.polygon)) for (const s of edges(r.polygon)) changedEdges.push({ level: r.level, s });
  const baseDoor = new Map<string, any>(base.doors.map((d: any) => [d.id, d]));
  const affectedDoors = new Set<string>(touchedDoors);
  for (const d of doc.doors) {
    if (!isSeg(d.segment)) continue;
    const bd = baseDoor.get(d.id);
    if (changedEdges.some((x) => x.level === d.level && segOnSeg(d.segment, x.s, eps)) || (bd && isSeg(bd.segment) && changedEdges.some((x) => x.level === bd.level && segOnSeg(bd.segment, x.s, eps)))) {
      delete d.rooms;
      affectedDoors.add(d.id);
    }
    if (bd && !samePoly(bd.segment, d.segment)) { delete d.width_m; affectedDoors.add(d.id); }
  }
  // Rule 3: a stated target is dropped when no room contains it, or the room containing it has a different tag from the
  // room that contained it in the base. A kept target whose stated room changed shape (or went) has `room` unset.
  const dropped: Dropped = { targets: [], zones: [] };
  const baseTarget = new Map<string, any>(base.targets.map((t: any) => [t.id, t]));
  doc.targets = doc.targets.filter((t: any) => {
    const bt = baseTarget.get(t.id);
    if (!bt || !isPt(t.point)) return true;
    const was = bt.room !== undefined ? baseRoom.get(bt.room) : roomAt(base, bt.level, bt.point);
    let now: any;
    if (t.room !== undefined && room(t.room) && !changed.has(t.room)) now = room(t.room);
    else { if (t.room !== undefined) delete t.room; now = roomAt(doc, t.level, t.point); }
    if (!now || !was || tagOf(now, syn) !== tagOf(was, base.synonyms)) { dropped.targets.push(t.id); return false; }
    return true;
  });
  // Rule 4: a zone whose centroid changes room is dropped.
  const baseZone = new Map<string, any>(base.zones.map((z: any) => [z.id, z]));
  doc.zones = doc.zones.filter((z: any) => {
    const bz = baseZone.get(z.id);
    if (!bz || !isPoly(z.polygon) || !isPoly(bz.polygon)) return true;
    const was = roomAt(base, bz.level, centroid(bz.polygon))?.id, now = roomAt(doc, z.level, centroid(z.polygon))?.id;
    if (now !== was) { dropped.zones.push(z.id); return false; }
    return true;
  });

  // ---- Validation (§11.2) ----
  // Geometry: every edited polygon simple, counter-clockwise, ≥ 3 vertices.
  for (const id of changed) {
    const r = room(id);
    if (r && (!isPoly(r.polygon) || !isSimplePolygon(r.polygon) || signedArea(r.polygon) <= 0)) err('E_VARIANT_GEOMETRY', `rooms/${id}: polygon is not simple (or not counter-clockwise, or < 3 vertices)`);
  }
  if (errs.length) return errs;
  // Overlap: two rooms of a level, at least one changed, overlapping by > ε².
  const seenPair = new Set<string>();
  for (const id of changed) {
    const r = room(id);
    if (!r) continue;
    for (const q of doc.rooms) {
      if (q === r || q.level !== r.level || !isPoly(q.polygon)) continue;
      const key = [r.id, q.id].sort().join('|');
      if (seenPair.has(key)) continue;
      seenPair.add(key);
      const a = overlapArea(r.polygon, q.polygon);
      if (a > eps * eps) err('E_VARIANT_OVERLAP', `rooms/${r.id} overlaps rooms/${q.id} by ${a.toFixed(3)} m²`);
    }
  }
  if (errs.length) return errs;
  // Doors: an added, moved or affected door must lie within ε of a boundary joining two rooms (or a room and outside on
  // the ground level).
  // (owner 2026-10-22, D1–D10, step 1) any threshold, per §1.3 rule 6 as generalised: one room is legal on a grade level, or
  // for a glazed or half threshold on any level.
  const grade = new Set<string>(doc.levels.filter((l: any) => isGrade(l)).map((l: any) => l.id));
  for (const d of doc.doors) {
    if (!affectedDoors.has(d.id)) continue;
    if (!isSeg(d.segment)) { err('E_VARIANT_DOOR', `doors/${d.id}: no segment`); continue; }
    const on = doc.rooms.filter((r: any) => r.level === d.level && isPoly(r.polygon) && edges(r.polygon).some((s) => segOnSeg(d.segment, s, eps)));
    if (!(on.length === 2 || (on.length === 1 && (grade.has(d.level) || !isPassable(d))))) err('E_VARIANT_DOOR', `doors/${d.id}: lies on ${on.length} room boundar${on.length === 1 ? 'y' : 'ies'}${on.length === 1 ? ' off a grade level' : ''}, not on a wall joining two rooms`);
  }
  if (errs.length) return errs;
  // References: a dropped or removed target, zone or room that a service point, zone or vertical-link stop refers to.
  const has = (arr: string, id: unknown) => doc[arr].some((x: any) => x.id === id);
  for (const s of doc.service_points) {
    if (s.target !== undefined && !has('targets', s.target)) err('E_VARIANT_REF', `service_points/${s.id}: its target ${s.target} was ${dropped.targets.includes(s.target) ? 'dropped' : 'removed'}`);
    if (s.queue_zone !== undefined && !has('zones', s.queue_zone)) err('E_VARIANT_REF', `service_points/${s.id}: its queue zone ${s.queue_zone} was ${dropped.zones.includes(s.queue_zone) ? 'dropped' : 'removed'}`);
  }
  for (const z of doc.zones) if (z.room !== undefined && !room(z.room)) err('E_VARIANT_REF', `zones/${z.id}: its room ${z.room} was removed`);
  for (const v of doc.vertical_links) for (const s of v.stops ?? []) if (s.zone !== undefined && !has('zones', s.zone)) err('E_VARIANT_REF', `vertical_links/${v.id}: its stop zone ${s.zone} was removed`);
  if (errs.length) return errs;
  // Reachability: a new or changed room with targets, and every room reachable in the base, reachable on the room graph.
  const now = reachableRooms(doc, eps), was = reachableRooms(base, eps);
  for (const r of doc.rooms) {
    const tag = tagOf(r, syn);
    const capacity = r.capacity ?? (isPoly(r.polygon) ? Math.floor(Math.abs(signedArea(r.polygon)) / (r.density_m2_per_person ?? TAG_DEFAULTS[tag]?.density ?? 100)) : 0);
    const withTargets = doc.targets.some((t: any) => t.room === r.id || (t.room === undefined && t.level === r.level && isPt(t.point) && roomAt(doc, t.level, t.point) === r))
      || (AUTO_TARGET_TAGS.includes(tag) && (tag === 'unit' || capacity > 0));
    if (((changed.has(r.id) && withTargets) || was.has(r.id)) && !now.has(r.id)) err('E_VARIANT_UNREACHABLE', `rooms/${r.id} cannot be reached from an entrance or a vertical link`);
  }
  if (errs.length) return errs;
  // Rule 5: load; the loader's errors pass through.
  const loaded = loadPlan(structuredClone(doc));
  if (Array.isArray(loaded)) return loaded;
  return { stated: JSON.parse(canonicalJson(doc)), dropped };
}

/** The loader's verdict on a malformed stated file (schema errors). */
function loadErrors(doc: unknown): LoaderError[] {
  const r = loadPlan(structuredClone(doc));
  return Array.isArray(r) ? r : [{ code: 'E_VARIANT_STATED', message: 'the stated file is not a plan' }];
}

/**
 * The edited stated file (§6): `applyPlanEdits` without the dropped lists. Its `canonicalJson` is the applied plan.json
 * the What-if exports; an empty edit list returns the file unchanged (same canonical bytes).
 */
export function applyEditsStated(stated: unknown, edits: readonly AnyEdit[]): unknown | LoaderError[] {
  const r = applyPlanEdits(stated, edits);
  return Array.isArray(r) ? r : r.stated;
}
