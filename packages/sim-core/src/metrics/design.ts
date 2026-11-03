// Design-question metrics (P6 rework, owner 2026-10-18): pure functions over the plan, the resolved run config and a
// run's own contract types (EventRecord[], RunRecord). Nothing here is specific to one plan: anchors, cores and amenities
// are found by programme tag, vertical-link type and target type, so any plan that loads through `loadPlan` works.
//
// (1) core & vertical placement — walk distance / time from each anchor to the nearest stair, lift and core stop;
// (2) circulation sizing — time lost queueing (person-seconds vs free flow) per door, stair, lift stop, service point;
// (3) amenity & programme placement — walk time from each anchor to the nearest room of each amenity tag; crowding;
// (4) collaboration potential — encounters counted per walk-grid cell, per room category, per person-hour.
import { centroid, dist, type Pt } from '../geom';
import type { RunConfig } from '../config';
import { TAG_DEFAULTS, type Plan, type ProgrammeTag } from '../plan/schema';
import { isExit, isPassable } from '../plan/thresholds';
import type { EventRecord } from '../record/events';
import type { RunRecord } from '../record/runRecord';
import { Router, accessRank, isCrossLeg, type Route } from '../actor/route';
import { centre, DIRS, type WalkGrid } from '../spatial/grid';
import { pointInPolygon } from '../geom';
import { programmesOf } from '../programmes/labels';
import { residentialRun, residentialStatic, type ResidentialRun, type ResidentialStatic } from './residentialDesign';
import type { RoomGraph } from '../spatial/graph';
import { buildSpatial } from '../spatial/spatial';
import { heldByRoom, type HeldRecord, type HeldRun } from './held';

type QueueRec = Extract<EventRecord, { kind: 'queue' }>;

export interface DesignSpatial { grids: WalkGrid[]; graph: RoomGraph; router: Router }

/** Grids, graph and router exactly as `createSim` builds them for this plan and config (same walk cell, stair speed, lift timing). */
export function designSpatial(plan: Plan, config: RunConfig): DesignSpatial {
  const el = config.parameters.elevator;
  const presetInterval = el[config.preset === 'residential' ? 'residential' : 'office'].interval_s;
  const { grids, graph } = buildSpatial(plan, {
    walk_cell_m: config.run.walk_cell_m, stair_free_mps: config.parameters.stair.free_mps, walk_mps: config.parameters.speed.free_mean_mps,
    elevator: { interval_s: presetInterval, wait_factor: el.wait_factor, ...el.boarding },
  });
  return { grids, graph, router: new Router({ plan, grids, graph }, config.parameters.speed.free_mean_mps, config.parameters.stair.free_mps) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Anchors

/** Where people are based: a desk, a unit, or an anchor room without desks. */
export interface Anchor { id: string; level: string; point: Pt; room: string; kind: 'desk' | 'unit-door' | 'room-centroid' }

/**
 * Anchors (A): every `desk` target in a room whose tag is an anchor tag (spec §1.4 role `anchor`: open-plan, cellular,
 * unit, …); a `unit` room counts once, at the midpoint of its first door (as spec §11 "unit door → nearest elevator
 * stop"); an anchor room with neither desks nor a unit door counts once at its centroid.
 */
export function anchorsOf(plan: Plan): Anchor[] {
  const out: Anchor[] = [];
  for (const r of plan.rooms) {
    if (TAG_DEFAULTS[r.tag]?.role !== 'anchor') continue;
    if (r.tag === 'unit') {
      const d = plan.doors.find((x) => x.rooms.includes(r.id));
      if (d) { out.push({ id: r.id, level: r.level, point: mid(d.segment[0], d.segment[1]), room: r.id, kind: 'unit-door' }); continue; }
    }
    const desks = plan.targets.filter((t) => t.room === r.id && t.type === 'desk');
    if (desks.length) for (const t of desks) out.push({ id: t.id, level: t.level, point: t.point, room: r.id, kind: 'desk' });
    else out.push({ id: r.id, level: r.level, point: centroid(r.polygon), room: r.id, kind: 'room-centroid' });
  }
  return out;
}

const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

// ---------------------------------------------------------------------------------------------------------------------
// Route timing

export interface Trip { m: number; s: number; levels: number; via: string[] }

/**
 * Time of a planned route at the mean free speed (no crowding): walk legs ÷ `speed.free_mean_mps`, stair legs at
 * `stair.free_mps` (their `duration_s`), lift legs = door cycle + travel + the expected wait wait_factor × interval
 * (spec §7 elevator edge cost; **A**: the expected, not the simulated, wait). m = walked + climbed length.
 */
export function tripOf(route: Route, config: RunConfig, graph: RoomGraph): Trip {
  const v = config.parameters.speed.free_mean_mps;
  let m = 0, s = 0, levels = 0;
  const via: string[] = [];
  for (const leg of route.legs) {
    if (leg.kind === 'walk') { m += leg.length_m; s += leg.length_m / v; continue; }
    // Steps / ramp crossing (§1.2): its time at the nominal speed; the horizontal length is already in the walk legs.
    if (isCrossLeg(leg)) { s += leg.duration_s; continue; }
    levels++; via.push(leg.link);
    m += leg.length_m; s += leg.duration_s;
    if (leg.kind === 'elevator') s += graph.edges.find((e) => e.via === leg.link && e.kind === 'elevator')?.wait_s ?? 0;
  }
  return { m, s, levels, via };
}

const levelIdx = (plan: Plan, id: string) => plan.levels.findIndex((l) => l.id === id);

/** Best trip from p to any of the candidate points, exact routes with a straight-line lower bound to prune (A* + string pulling, §7). */
function nearestTrip(plan: Plan, config: RunConfig, sp: DesignSpatial, from: { level: string; point: Pt }, cands: { level: string; point: Pt; ref: string }[]):
  (Trip & { ref: string }) | null {
  const v = config.parameters.speed.free_mean_mps, opts = { access: accessRank('occupant'), no_stair: false };
  const fi = levelIdx(plan, from.level);
  const ordered = cands.map((c) => ({ c, lb: dist(from.point, c.point) / v })).sort((a, b) => a.lb - b.lb || (a.c.ref < b.c.ref ? -1 : 1));
  let best: (Trip & { ref: string }) | null = null;
  for (const { c, lb } of ordered) {
    if (best && lb >= best.s) break;
    const r = sp.router.route({ level: fi, p: from.point }, { level: levelIdx(plan, c.level), p: c.point }, opts);
    if (!r) continue;
    const t = tripOf(r, config, sp.graph);
    if (!best || t.s < best.s - 1e-9) best = { ...t, ref: c.ref };
  }
  return best;
}

export interface Dist { n: number; mean: number; p90: number; max: number }
/** Mean, 90th percentile (nearest rank, A) and max; n = 0 ⇒ NaN. */
export function distOf(xs: readonly number[]): Dist {
  if (!xs.length) return { n: 0, mean: NaN, p90: NaN, max: NaN };
  const s = [...xs].sort((a, b) => a - b);
  return { n: s.length, mean: s.reduce((a, b) => a + b, 0) / s.length, p90: s[Math.max(0, Math.ceil(0.9 * s.length) - 1)], max: s[s.length - 1] };
}

// ---------------------------------------------------------------------------------------------------------------------
// (1) Core & vertical placement

export interface CoreRow {
  anchor: string; level: string; point: Pt; room: string;
  stair: (Trip & { ref: string }) | null; lift: (Trip & { ref: string }) | null;
  /** Nearest stop of either kind (by time). */
  core: (Trip & { ref: string; type: 'stair' | 'elevator' }) | null;
  /** Nearest-core route longer than half the plate's longest bounding-box side (A). */
  crosses_plate: boolean;
  /** Egress (owner decision 2026-10-20, item 8): walk-grid route to the nearest door of an EXIT stair on the anchor's
   *  level (`ref` = stair link, `door` = the stair room's door); null when the level has no exit stair or no route. */
  exit?: (Trip & { ref: string; door: string }) | null;
}
export interface CoreLevel { level: string; anchors: number; plate_len_m: number; core_s: Dist; core_m: Dist; stair_s: Dist; lift_s: Dist; crosses_plate_share: number; /** Route length to the nearest exit-stair door (egress). */ exit_m?: Dist }
export interface CoreAccess { rows: CoreRow[]; levels: CoreLevel[] }

export function plateLength(plan: Plan, level: string): number {
  const pts = plan.rooms.filter((r) => r.level === level).flatMap((r) => r.polygon);
  if (!pts.length) return 0;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

/** Walk distance and time from every anchor to the nearest stair stop, lift stop and core stop on its own level (geometry: no seed). */
export function coreAccess(plan: Plan, config: RunConfig, sp: DesignSpatial = designSpatial(plan, config)): CoreAccess {
  const stops = (level: string, type: 'stair' | 'elevator') => plan.vertical_links.filter((v) => v.type === type)
    .flatMap((v) => v.stops.filter((s) => s.level === level).map((s) => ({ level, point: s.point, ref: v.id })));
  const exits = new Map(plan.levels.map((l) => [l.id, exitPoints(plan, sp, l.id)]));
  const rows: CoreRow[] = anchorsOf(plan).map((a) => {
    const stair = nearestTrip(plan, config, sp, a, stops(a.level, 'stair'));
    const lift = nearestTrip(plan, config, sp, a, stops(a.level, 'elevator'));
    const core = !stair && !lift ? null : !lift || (stair && stair.s <= lift.s) ? { ...stair!, type: 'stair' as const } : { ...lift, type: 'elevator' as const };
    const ex = exits.get(a.level) ?? [];
    const e = ex.length ? nearestTrip(plan, config, sp, a, ex.map((x) => ({ level: a.level, point: x.point, ref: `${x.exit}|${x.threshold}` }))) : null;
    const exit = e ? { ...e, ref: e.ref.slice(0, e.ref.indexOf('|')), door: e.ref.slice(e.ref.indexOf('|') + 1) } : null;
    return { anchor: a.id, level: a.level, point: a.point, room: a.room, stair, lift, core, crosses_plate: !!core && core.m > plateLength(plan, a.level) / 2, exit };
  });
  const levels = plan.levels.map((l): CoreLevel => {
    const rs = rows.filter((r) => r.level === l.id);
    const withCore = rs.filter((r) => r.core);
    return {
      level: l.id, anchors: rs.length, plate_len_m: plateLength(plan, l.id),
      core_s: distOf(withCore.map((r) => r.core!.s)), core_m: distOf(withCore.map((r) => r.core!.m)),
      stair_s: distOf(rs.filter((r) => r.stair).map((r) => r.stair!.s)), lift_s: distOf(rs.filter((r) => r.lift).map((r) => r.lift!.s)),
      crosses_plate_share: withCore.length ? withCore.filter((r) => r.crosses_plate).length / withCore.length : NaN,
      exit_m: distOf(rs.filter((r) => r.exit).map((r) => r.exit!.m)),
    };
  }).filter((l) => l.anchors > 0);
  return { rows, levels };
}

/**
 * Egress exit points of a level (spec §11 "Egress exit points"; owner 2026-10-20, item 8; generalised owner 2026-10-22,
 * D1–D10, step 1, D4). An exit is an exit stair (`vertical_links[].exit`) or an entrance with resolved `exit` true
 * (`isExit`: a street entrance by default). Points: every passable threshold of the room that holds an exit stair's stop
 * on this level (`exit` = the link id), plus the outside threshold of every exit entrance on this level (`exit` = the
 * entrance id). Each point is the threshold midpoint, or (A) a point 0.3 m off it on either side when the midpoint's walk
 * cell is blocked (a threshold on a wall line can fall in a blocked cell). The route length to it is the travel distance
 * to the exit the building code measures (NBC / VBBL 3.4.2.5).
 */
export function exitPoints(plan: Plan, sp: Pick<DesignSpatial, 'grids'>, level: string): { exit: string; threshold: string; point: Pt }[] {
  const out: { exit: string; threshold: string; point: Pt }[] = [];
  const li = levelIdx(plan, level), g = sp.grids[li];
  const ok = (p: Pt) => { const c = g ? cellOfPt(g, p) : -1; return c >= 0 && g.walkable[c] === 1; };
  /** Midpoint, else 0.3 m off it: first the side away from `inner` (the approach), then the other. */
  const pointOf = (d: Plan['doors'][number], inner: string | undefined): Pt | undefined => {
    const m = mid(d.segment[0], d.segment[1]), dx = d.segment[1][0] - d.segment[0][0], dy = d.segment[1][1] - d.segment[0][1], len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const cands: Pt[] = [m, [m[0] + 0.3 * nx, m[1] + 0.3 * ny], [m[0] - 0.3 * nx, m[1] - 0.3 * ny]];
    const off = cands.slice(1).sort((p, q) => Number(roomAtCell(plan, g, p) === inner) - Number(roomAtCell(plan, g, q) === inner));
    return ok(m) ? m : off.find(ok);
  };
  for (const v of plan.vertical_links) {
    if (v.type !== 'stair' || !v.exit) continue;
    const stop = v.stops.find((s) => s.level === level);
    if (!stop) continue;
    for (const d of plan.doors.filter((x) => x.level === level && isPassable(x) && x.rooms.includes(stop.room))) {
      // Prefer the midpoint; else the side outside the stair room (the approach), else the stair side.
      const p = pointOf(d, stop.room);
      if (p) out.push({ exit: v.id, threshold: d.id, point: p });
    }
  }
  for (const e of plan.entrances) {
    if (!e.door || !isExit(e)) continue;
    const d = plan.doors.find((x) => x.id === e.door);
    if (!d || d.level !== level || !isPassable(d) || d.rooms[1] !== 'outside') continue;
    // Outside the building there is no walk cell: the inner side is the only approach (A).
    const p = pointOf(d, undefined);
    if (p) out.push({ exit: e.id, threshold: d.id, point: p });
  }
  return out;
}

/** Exit-stair doors of a level (egress, item 8): the exit-stair part of `exitPoints` as `{link, door, point}` (kept for callers). */
export function exitDoors(plan: Plan, sp: Pick<DesignSpatial, 'grids'>, level: string): { link: string; door: string; point: Pt }[] {
  const stairs = new Set(plan.vertical_links.map((v) => v.id));
  return exitPoints(plan, sp, level).filter((x) => stairs.has(x.exit)).map((x) => ({ link: x.exit, door: x.threshold, point: x.point }));
}

function cellOfPt(g: WalkGrid, p: Pt): number {
  const i = Math.floor((p[0] - g.x0) / g.cell), j = Math.floor((p[1] - g.y0) / g.cell);
  return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1 : j * g.nx + i;
}
function roomAtCell(plan: Plan, g: WalkGrid | undefined, p: Pt): string | undefined {
  const c = g ? cellOfPt(g, p) : -1;
  return c >= 0 && g!.room[c] >= 0 ? plan.rooms[g!.room[c]].id : undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// (3) Amenity & programme placement

/** Programme tags treated as amenities for walk-time catchments (A; whichever of them the plan has). */
export const AMENITY_TAGS: readonly ProgrammeTag[] = ['cafe-kitchen', 'wc', 'meeting', 'print-aux', 'amenity', 'parcel-room'];

export interface AmenityRow { anchor: string; level: string; point: Pt; trip: (Trip & { ref: string }) | null }
export interface AmenityTag { tag: ProgrammeTag; rooms: string[]; rows: AmenityRow[]; s: Dist; m: Dist; other_level_share: number; unreachable: number }

/**
 * Per amenity tag present in the plan: from every anchor, the trip to the nearest room of that tag (any level; the
 * destination is the room's nearest target, else its centroid). Geometry only (no seed).
 */
export function amenityAccess(plan: Plan, config: RunConfig, sp: DesignSpatial = designSpatial(plan, config), tags: readonly ProgrammeTag[] = AMENITY_TAGS): AmenityTag[] {
  const anchors = anchorsOf(plan);
  const out: AmenityTag[] = [];
  for (const tag of tags) {
    const rooms = plan.rooms.filter((r) => r.tag === tag);
    if (!rooms.length) continue;
    const cands = rooms.flatMap((r) => {
      const ts = plan.targets.filter((t) => t.room === r.id);
      return ts.length ? ts.map((t) => ({ level: r.level, point: t.point, ref: r.id })) : [{ level: r.level, point: centroid(r.polygon), ref: r.id }];
    });
    const rows = anchors.map((a): AmenityRow => {
      // Per room keep only the target nearest to the anchor: the trip ends at the room, not at one particular seat.
      const byRoom = new Map<string, { level: string; point: Pt; ref: string }>();
      for (const c of cands) {
        const k = byRoom.get(c.ref);
        const d = c.level === a.level ? dist(a.point, c.point) : Infinity;
        if (!k || d < (k.level === a.level ? dist(a.point, k.point) : Infinity)) byRoom.set(c.ref, c);
      }
      return { anchor: a.id, level: a.level, point: a.point, trip: nearestTrip(plan, config, sp, a, [...byRoom.values()]) };
    });
    const ok = rows.filter((r) => r.trip);
    out.push({
      tag, rooms: rooms.map((r) => r.id), rows,
      s: distOf(ok.map((r) => r.trip!.s)), m: distOf(ok.map((r) => r.trip!.m)),
      other_level_share: ok.length ? ok.filter((r) => r.trip!.levels > 0).length / ok.length : NaN,
      unreachable: rows.length - ok.length,
    });
  }
  return out;
}

/** Per room: peak occupancy (run record) against the plan capacity (spec §1.4 density rule); ratio > 1 = over capacity. */
export function crowding(plan: Plan, record: RunRecord): { room: string; tag: ProgrammeTag; level: string; peak: number; capacity: number; ratio: number; time_of_use_s: number }[] {
  return plan.rooms.map((r) => {
    const ps = record.summary.per_space[r.id];
    const peak = ps?.peak_occupancy ?? 0;
    return { room: r.id, tag: r.tag, level: r.level, peak, capacity: r.capacity, ratio: r.capacity > 0 ? peak / r.capacity : NaN, time_of_use_s: ps?.time_of_use_s ?? 0 };
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// (2) Circulation sizing

export type ElementKind = 'door' | 'stair' | 'lift' | 'service';
export interface ElementDelay {
  /** Queue id as logged (door id, stair link id, `${lift}:${level}`, service point id). */
  id: string; kind: ElementKind; label: string;
  /** Where to pin it, per level it is on. */
  at: { level: string; point: Pt }[];
  /** Door / stair clear width [m] where the plan gives one. */
  width_m?: number;
  waits: number;
  /** Σ (t_served − t_join): person-seconds lost queueing — in free flow nobody waits. */
  delay_ps: number;
  mean_s: number; p95_s: number;
  /** Most people queueing at once, and the first sim time it happened. */
  max_queue: number; max_queue_t: number;
}

/** Locate a queue id in the plan; null when the id is not a door, stair, lift stop or service point of this plan. */
export function elementOf(plan: Plan, id: string): Pick<ElementDelay, 'kind' | 'label' | 'at' | 'width_m'> | null {
  const d = plan.doors.find((x) => x.id === id);
  if (d) return { kind: 'door', label: `door ${d.id}`, at: [{ level: d.level, point: mid(d.segment[0], d.segment[1]) }], width_m: d.width_m };
  const sp = plan.service_points.find((x) => x.id === id);
  if (sp) {
    const t = plan.targets.find((x) => x.id === sp.target);
    return { kind: 'service', label: `service point ${sp.id}`, at: t ? [{ level: t.level, point: t.point }] : [] };
  }
  const v = plan.vertical_links.find((x) => x.id === id);
  if (v && v.type !== 'ramp') return { kind: 'stair', label: `${v.type} ${v.id}`, at: v.stops.map((s) => ({ level: s.level, point: s.point })), width_m: v.stair?.width_m };
  const k = id.lastIndexOf(':');
  if (k > 0) {
    const lv = plan.vertical_links.find((x) => x.id === id.slice(0, k) && x.type === 'elevator'), level = id.slice(k + 1);
    const s = lv?.stops.find((x) => x.level === level);
    if (lv && s) return { kind: 'lift', label: `lift ${lv.id} at ${level}`, at: [{ level, point: s.point }] };
  }
  return null;
}

/** Time lost queueing per element from the `queue` records whose join time lies in [t0, t1) (default: whole run), largest first. */
export function elementDelays(plan: Plan, events: readonly EventRecord[], span: { t0_s: number; t1_s: number } = { t0_s: -Infinity, t1_s: Infinity }): ElementDelay[] {
  const by = new Map<string, QueueRec[]>();
  for (const e of events) if (e.kind === 'queue' && e.t_join >= span.t0_s && e.t_join < span.t1_s) (by.get(e.queue) ?? by.set(e.queue, []).get(e.queue)!).push(e);
  const out: ElementDelay[] = [];
  for (const [id, qs] of by) {
    const el = elementOf(plan, id);
    if (!el) continue;
    const w = qs.map((q) => q.t_served - q.t_join).sort((a, b) => a - b);
    const delay = w.reduce((s, x) => s + x, 0);
    // Max concurrent queue: sweep joins (+1) and services (−1) over [t_join, t_served); a service at t ends before a join at t.
    const ev = qs.flatMap((q) => (q.t_served > q.t_join ? [[q.t_join, 1], [q.t_served, -1]] : [])).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let n = 0, max = 0, maxT = NaN;
    for (const [t, d] of ev) { n += d; if (n > max) { max = n; maxT = t; } }
    out.push({ id, ...el, waits: w.length, delay_ps: delay, mean_s: delay / w.length, p95_s: w[Math.max(0, Math.ceil(0.95 * w.length) - 1)], max_queue: max, max_queue_t: maxT });
  }
  return out.sort((a, b) => b.delay_ps - a.delay_ps || (a.id < b.id ? -1 : 1));
}

export interface VerticalUse { lift_trips: number; stair_trips: number; stair_share: number; lift_wait: Dist & { p95: number } }

/**
 * Vertical trips (**A**, derived from the log): an actor's trip changes level where two of its consecutive
 * `door_crossing` records are on different levels; it is a lift trip when that actor has a lift-stop `queue` record
 * (every boarding writes one) joined between the two crossings, otherwise a stair trip. Ramp entry/exit records split
 * this inference at their real landing levels and explicitly exclude the ramp itself. Lift wait from queue records.
 */
export function verticalUse(plan: Plan, events: readonly EventRecord[]): VerticalUse {
  const doorLevel = new Map(plan.doors.map((d) => [d.id, d.level]));
  const liftKeys = new Set(plan.vertical_links.filter((v) => v.type === 'elevator').flatMap((v) => v.stops.map((s) => `${v.id}:${s.level}`)));
  const crossings = new Map<number, { t: number; order: number; level: string; ramp_from?: string }[]>(), boards = new Map<number, {t:number;order:number}[]>();
  const rampActors = new Set<number>();
  const waits: number[] = [];
  for (const [order,e] of events.entries()) {
    if (e.kind === 'door_crossing') (crossings.get(e.actor) ?? crossings.set(e.actor, []).get(e.actor)!).push({ t: e.t, order, level: doorLevel.get(e.door) ?? '' });
    if (e.kind === 'ramp_traversal') {
      rampActors.add(e.actor);
      const cs = crossings.get(e.actor) ?? crossings.set(e.actor, []).get(e.actor)!;
      cs.push({t:e.t0,order,level:e.from_level},{t:e.t1,order,level:e.to_level,ramp_from:e.from_level});
    }
    if (e.kind === 'queue' && liftKeys.has(e.queue)) { (boards.get(e.actor) ?? boards.set(e.actor, []).get(e.actor)!).push({t:e.t_join,order}); waits.push(e.t_served - e.t_join); }
  }
  let lift = 0, stair = 0;
  for (const [actor, cs] of crossings) {
    // Ramp times are physical; door times mark a step's end. Their emission order preserves level order even
    // when the entire ramp and both door crossings occur in one step. Legacy actors keep timestamp inference.
    const ramp = rampActors.has(actor);
    if (!ramp) cs.sort((a, b) => a.t - b.t);
    const bs = boards.get(actor) ?? [];
    for (let i = 1; i < cs.length; i++) {
      if (cs[i].level === cs[i - 1].level) continue;
      if (cs[i].ramp_from === cs[i - 1].level) continue;
      if (bs.some((b) => ramp ? b.order >= cs[i - 1].order && b.order <= cs[i].order : b.t >= cs[i - 1].t && b.t <= cs[i].t)) lift++; else stair++;
    }
  }
  const d = distOf(waits), s = [...waits].sort((a, b) => a - b);
  return { lift_trips: lift, stair_trips: stair, stair_share: lift + stair ? stair / (lift + stair) : NaN, lift_wait: { ...d, p95: s.length ? s[Math.max(0, Math.ceil(0.95 * s.length) - 1)] : NaN } };
}

// ---------------------------------------------------------------------------------------------------------------------
// (4) Collaboration potential

export type RoomCategory = 'circulation' | 'workspace' | 'amenity' | 'meeting' | 'other';
export function roomCategory(tag: ProgrammeTag, isCirculation: boolean): RoomCategory {
  if (isCirculation) return 'circulation';
  if (tag === 'meeting') return 'meeting';
  if (TAG_DEFAULTS[tag]?.role === 'anchor') return 'workspace';
  if ((AMENITY_TAGS as readonly string[]).includes(tag)) return 'amenity';
  return 'other';
}

export const ENCOUNTER_KINDS = ['planned', 'chance', 'copresence'] as const;
export type EncounterKind = (typeof ENCOUNTER_KINDS)[number];
export interface EncounterCell { level: string; cell: number; x: number; y: number; room: string | null; category: RoomCategory | null; planned: number; chance: number; copresence: number }
export interface LocatedEncounters {
  /** Walk-grid cells with at least one encounter (cell index = the sim's walk grid of that level, centre x, y in metres). */
  cells: EncounterCell[];
  totals: Record<EncounterKind, number>;
  by_category: Record<RoomCategory, Record<EncounterKind, number>>;
  /** Person-hours present in rooms over the run (Σ per_space.mean_occupancy × duration ÷ 3600). */
  person_hours: number;
}

/** Encounter episodes (planned, chance, co-presence) counted where they started: per walk-grid cell, per room category. */
export function locatedEncounters(plan: Plan, grids: readonly WalkGrid[], events: readonly EventRecord[], record?: RunRecord): LocatedEncounters {
  const cells = new Map<string, EncounterCell>();
  const zero = (): Record<EncounterKind, number> => ({ planned: 0, chance: 0, copresence: 0 });
  const totals = zero();
  const by_category = { circulation: zero(), workspace: zero(), amenity: zero(), meeting: zero(), other: zero() } as Record<RoomCategory, Record<EncounterKind, number>>;
  for (const e of events) {
    if (e.kind !== 'encounter' || !(ENCOUNTER_KINDS as readonly string[]).includes(e.encounter)) continue;
    const k = e.encounter as EncounterKind;
    totals[k]++;
    const g = grids.find((x) => x.level === e.level);
    if (!g || e.cell < 0 || e.cell >= g.nx * g.ny) continue;
    const key = `${e.level}:${e.cell}`;
    let c = cells.get(key);
    if (!c) {
      const ri = g.room[e.cell], room = ri >= 0 ? plan.rooms[ri] : undefined;
      c = { level: e.level, cell: e.cell, x: g.x0 + ((e.cell % g.nx) + 0.5) * g.cell, y: g.y0 + (Math.floor(e.cell / g.nx) + 0.5) * g.cell,
        room: room?.id ?? null, category: room ? roomCategory(room.tag, room.is_circulation) : null, ...zero() };
      cells.set(key, c);
    }
    c[k]++;
    if (c.category) by_category[c.category][k]++;
  }
  const person_hours = record ? Object.values(record.summary.per_space).reduce((s, r) => s + r.mean_occupancy, 0) * record.duration_s / 3600 : NaN;
  return { cells: [...cells.values()].sort((a, b) => (a.level < b.level ? -1 : a.level > b.level ? 1 : a.cell - b.cell)), totals, by_category, person_hours };
}


// ---------------------------------------------------------------------------------------------------------------------
// Bundles

/** Seed-independent part (plan geometry + config): computed once per plan option. */
/**
 * Egress of the dwell places (spec §11 "Egress exit points"; owner 2026-10-22, D1–D10, step 1): on every level with no
 * desk, each `targets[]` point's route to the nearest exit point of its level (`exitPoints`), so a level without desks (a
 * residential ground floor with a street exit) gets an egress verdict; levels with desks keep the per-desk rows of
 * `coreAccess` (as built, so ARCH540 A / B are unchanged). `exit` null: the level has no exit point or no route.
 */
export interface EgressPlace { target: string; level: string; room: string; point: Pt; type: string; exit: (Trip & { ref: string; door: string }) | null }
export function egressPlaces(plan: Plan, config: RunConfig, sp: DesignSpatial = designSpatial(plan, config)): EgressPlace[] {
  const exits = new Map(plan.levels.map((l) => [l.id, exitPoints(plan, sp, l.id)]));
  const tripTo = (level: string, point: Pt) => {
    const ex = exits.get(level) ?? [];
    if (!ex.length) return null;
    const e = nearestTrip(plan, config, sp, { level, point }, ex.map((x) => ({ level, point: x.point, ref: `${x.exit}|${x.threshold}` })));
    return e ? { ...e, ref: e.ref.slice(0, e.ref.indexOf('|')), door: e.ref.slice(e.ref.indexOf('|') + 1) } : null;
  };
  // §11.5 `egress_origins` per entry (step 3): office = desks (the per-desk rows of `coreAccess`) plus, as built, the dwell
  // places of levels without desks; residential = unit entry doors + the farthest point of each shared room (§11).
  const progs = programmesOf(plan, config);
  const out: EgressPlace[] = [];
  if (progs.includes('office') || !progs.includes('residential')) {
    const deskLevels = new Set(anchorsOf(plan).filter((a) => a.kind === 'desk').map((a) => a.level));
    for (const t of plan.targets) if (!deskLevels.has(t.level) && (exits.get(t.level)?.length ?? 0) > 0)
      out.push({ target: t.id, level: t.level, room: t.room, point: t.point, type: t.type, exit: tripTo(t.level, t.point) });
  }
  if (progs.includes('residential'))
    for (const o of residentialOrigins(plan, config, sp, exits)) out.push({ target: o.ref, level: o.level, room: o.room, point: o.point, type: o.kind, exit: tripTo(o.level, o.point) });
  return out;
}

/** Tags of the shared rooms whose farthest point is a residential egress origin (§11 "Residential egress origins"). */
export const SHARED_EGRESS_TAGS: readonly ProgrammeTag[] = ['parcel-room', 'laundry', 'garbage-room', 'bike-room', 'storage', 'amenity'];

/**
 * Residential egress origins (spec §11, owner 2026-10-22, D1–D10, step 3; owner 2026-10-24 answer (3)):
 * - unit entry doors: every passable threshold joining a unit to a non-unit room, at its midpoint, else 0.3 m off it toward
 *   the unit when the midpoint's walk cell is blocked (the `exitPoints` rule);
 * - shared rooms (and programme zones) tagged parcel-room, laundry, garbage-room, bike-room, storage or amenity: the
 *   walkable cell centre whose route to the nearest exit point on its level is longest (ties: lower x, then lower y). Routes
 *   are the exact walk-grid routes; an octile distance field over the grid orders the cells and bounds the search (a route
 *   is never longer than its octile path). On a level with no exit point the origin is the walkable cell nearest the
 *   space's centroid (A) and is listed "no exit on this level" (exit null; never 0, never dropped).
 */
export function residentialOrigins(plan: Plan, config: RunConfig, sp: DesignSpatial, exits = new Map(plan.levels.map((l) => [l.id, exitPoints(plan, sp, l.id)]))):
  { level: string; point: Pt; room: string; kind: 'unit-door' | 'shared'; ref: string }[] {
  const out: { level: string; point: Pt; room: string; kind: 'unit-door' | 'shared'; ref: string }[] = [];
  const units = new Set(plan.rooms.filter((r) => r.tag === 'unit').map((r) => r.id));
  for (const u of plan.rooms.filter((r) => r.tag === 'unit')) {
    const g = sp.grids[levelIdx(plan, u.level)];
    for (const d of plan.doors.filter((x) => x.level === u.level && isPassable(x) && x.rooms.includes(u.id) && x.rooms.some((r) => r !== u.id && r !== 'outside' && !units.has(r)))) {
      const m = mid(d.segment[0], d.segment[1]);
      let p: Pt | undefined = m;
      if (!walkableAt(g, m)) {
        const dx = d.segment[1][0] - d.segment[0][0], dy = d.segment[1][1] - d.segment[0][1], len = Math.hypot(dx, dy) || 1;
        const cands: Pt[] = [[m[0] + 0.3 * (-dy / len), m[1] + 0.3 * (dx / len)], [m[0] - 0.3 * (-dy / len), m[1] - 0.3 * (dx / len)]];
        p = cands.find((q) => walkableAt(g, q) && pointInPolygon(q, u.polygon)) ?? cands.find((q) => walkableAt(g, q));
      }
      if (p) out.push({ level: u.level, point: p, room: u.id, kind: 'unit-door', ref: d.id });
    }
  }
  const spaces: { id: string; room: number; level: string; poly: Pt[] | null }[] = [];
  plan.rooms.forEach((r, i) => { if (SHARED_EGRESS_TAGS.includes(r.tag)) spaces.push({ id: r.id, room: i, level: r.level, poly: null }); });
  for (const z of plan.zones) if (z.programme && SHARED_EGRESS_TAGS.includes(z.programme)) spaces.push({ id: z.id, room: plan.rooms.findIndex((r) => r.id === z.room), level: z.level, poly: z.polygon });
  const fields = new Map<string, Float64Array>();
  const v = config.parameters.speed.free_mean_mps, opts = { access: accessRank('occupant'), no_stair: false };
  for (const s of spaces) {
    if (s.room < 0) continue;
    const li = levelIdx(plan, s.level), g = sp.grids[li];
    if (!g) continue;
    const cells: number[] = [];
    for (let c = 0; c < g.walkable.length; c++) if (g.walkable[c] === 1 && g.room[c] === s.room && (!s.poly || pointInPolygon(centre(g, c), s.poly))) cells.push(c);
    if (!cells.length) continue;
    const ex = exits.get(s.level) ?? [];
    const roomId = plan.rooms[s.room].id;
    if (!ex.length) {
      const c0 = centroid(s.poly ?? plan.rooms[s.room].polygon);
      const best = cells.map((c) => ({ c, d: dist(centre(g, c), c0) })).sort((a, b) => a.d - b.d || a.c - b.c)[0];
      out.push({ level: s.level, point: centre(g, best.c), room: roomId, kind: 'shared', ref: s.id });
      continue;
    }
    let field = fields.get(s.level);
    if (!field) { field = octileField(g, ex.map((x) => x.point)); fields.set(s.level, field); }
    const order = cells.filter((c) => Number.isFinite(field![c])).sort((a, b) => field![b] - field![a] || a - b);
    let best: { p: Pt; m: number } | null = null;
    for (const c of order) {
      if (best && field[c] < best.m - 1e-9) break; // a route is never longer than its octile path
      const p = centre(g, c);
      let m = Infinity;
      for (const x of ex) {
        const r = sp.router.route({ level: li, p }, { level: li, p: x.point }, opts);
        if (r) m = Math.min(m, tripOf(r, config, sp.graph).m);
      }
      if (!Number.isFinite(m)) continue;
      if (!best || m > best.m + 1e-9 || (Math.abs(m - best.m) <= 1e-9 && (p[0] < best.p[0] || (p[0] === best.p[0] && p[1] < best.p[1])))) best = { p, m };
    }
    if (best) out.push({ level: s.level, point: best.p, room: roomId, kind: 'shared', ref: s.id });
  }
  return out;
}

const walkableAt = (g: WalkGrid | undefined, p: Pt) => { if (!g) return false; const c = cellOfPt(g, p); return c >= 0 && g.walkable[c] === 1; };

/** Octile walk distance [m] from the nearest of the source points to every cell (multi-source Dijkstra on the legal moves). */
function octileField(g: WalkGrid, sources: Pt[]): Float64Array {
  const d = new Float64Array(g.nx * g.ny).fill(Infinity);
  const heap: [number, number][] = [];
  const push = (k: number, c: number) => {
    heap.push([k, c]);
    for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = (): [number, number] => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
      }
    }
    return top;
  };
  for (const p of sources) { const c = cellOfPt(g, p); if (c >= 0) { const k = dist(p, centre(g, c)); if (k < d[c]) { d[c] = k; push(k, c); } } }
  while (heap.length) {
    const [k, c] = pop();
    if (k > d[c]) continue;
    const x = c % g.nx, y = (c - x) / g.nx;
    for (let i = 0; i < DIRS.length; i++) {
      if (!((g.nbr[c] >> i) & 1)) continue;
      const [dx, dy] = DIRS[i], n = (y + dy) * g.nx + (x + dx);
      const nk = k + g.cell * (dx && dy ? Math.SQRT2 : 1);
      if (nk < d[n]) { d[n] = nk; push(nk, n); }
    }
  }
  return d;
}

export interface DesignStatic { anchors: Anchor[]; core: CoreAccess; amenity: AmenityTag[]; /** Dwell-place egress on levels without desks (step 1); absent in a cache written before it. */ places?: EgressPlace[];
  /** Step 3: residential destinations, walks, through-routes and exposed entries (only when the plan's programmes include residential). */ residential?: ResidentialStatic }
export function designStatic(plan: Plan, config: RunConfig, sp: DesignSpatial = designSpatial(plan, config)): DesignStatic {
  const res = programmesOf(plan, config).includes('residential') ? residentialStatic(plan, config, sp) : undefined;
  return { anchors: anchorsOf(plan), core: coreAccess(plan, config, sp), amenity: amenityAccess(plan, config, sp), places: egressPlaces(plan, config, sp), ...(res ? { residential: res } : {}) };
}

/**
 * People who arrived (P6 visual review round 3, R3-FIX3): the number of distinct actor ids with at least one record in
 * the seed's event log (door crossings, dwells, queues, encounter pairs, event participants). A lunch re-entry or a
 * second visit counts once; a generated no-show (never in the log) not at all, unlike `population.arrived` (entries,
 * re-entries included) and `population.generated` (no-shows included). The per-person denominator of the scorecard.
 */
export function arrivedDistinct(events: readonly EventRecord[]): number {
  const ids = new Set<number>();
  for (const e of events) {
    if (e.kind === 'door_crossing' || e.kind === 'dwell' || e.kind === 'queue') ids.add(e.actor);
    else if (e.kind === 'encounter') { ids.add(e.a); ids.add(e.b); }
    else if (e.kind === 'event') for (const p of e.participants) ids.add(p);
  }
  return ids.size;
}

/** Per-seed part: from one run's event log and run record. */
export interface DesignRun { seed: number; delays: ElementDelay[]; vertical: VerticalUse; encounters: LocatedEncounters; crowding: ReturnType<typeof crowding>; metrics: Record<string, number>; /** Distinct people who arrived this seed (`arrivedDistinct`). */ arrived_distinct: number;
  /** Time held by full density cells, by room (owner decision 2026-10-20, item 3); absent when the run had no held recorder. */ held?: HeldRun;
  /** Step 3: residential run metrics (with the config and the residential static part). */ residential?: ResidentialRun }
export function designRun(plan: Plan, grids: readonly WalkGrid[], record: RunRecord, events: readonly EventRecord[], held?: HeldRecord | null, config?: RunConfig, res?: ResidentialStatic): DesignRun {
  return {
    seed: record.seed, delays: elementDelays(plan, events), vertical: verticalUse(plan, events),
    encounters: locatedEncounters(plan, grids, events, record), crowding: crowding(plan, record), metrics: { ...record.summary.metrics },
    arrived_distinct: arrivedDistinct(events),
    ...(held ? { held: heldByRoom(plan, grids, held) } : {}),
    ...(config && res ? { residential: residentialRun(plan, config, grids, res, record, events) } : {}),
  };
}

