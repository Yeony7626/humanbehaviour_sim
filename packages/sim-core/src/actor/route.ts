// Routing (spec §7): room-graph search picks the vertical links, grid A* + string pulling walks each level.
// Phase 3: per-actor options — access class (rooms above the actor's class are impassable, §1.4) and no-stair (§2.1).
import { centroid, dist, distPointSeg, segIntersect, type Pt, type Seg } from '../geom';
import { resolveThreshold } from '../plan/thresholds';
import { ACCESS_CLASSES, type AccessClass, type Plan } from '../plan/schema';
import type { GraphEdge, RoomGraph } from '../spatial/graph';
import { cellOf, findPath, polylineLength, type WalkGrid } from '../spatial/grid';
import { roomMask } from '../plan/access';

export interface WalkLeg { kind: 'walk'; level: number; polyline: Pt[]; length_m: number }
export interface LinkLeg { kind: 'stair' | 'elevator'; link: string; from_level: number; to_level: number; from: Pt; to: Pt; duration_s: number; length_m: number }
/**
 * A steps / ramp threshold crossing inside one level (§1.2 "Steps / ramp crossing", owner 2026-10-22, D1–D10, step 1): the
 * actor is held at `at` (the crossing point, on the threshold segment) in state 5 for `length_m` at the traversal speed
 * (steps: the actor's stair speed × LOS factor; ramp: free speed × `speed_factor`). `duration_s` is the nominal time.
 */
export interface CrossLeg { kind: 'steps' | 'ramp'; threshold: string; level: number; at: Pt; length_m: number; speed_factor: number; duration_s: number }
export interface RampLeg { kind: 'ramp-link'; link: string; from_level: number; to_level: number; from: Pt; to: Pt; duration_s: number; length_m: number; speed_factor: number }
export type Leg = WalkLeg | LinkLeg | CrossLeg | RampLeg;
export const isCrossLeg = (l: Leg): l is CrossLeg => l.kind === 'steps' || l.kind === 'ramp';
interface Held { id: string; seg: Seg; mode: 'steps' | 'ramp'; length_m: number; speed_factor: number }
export interface Route { legs: Leg[]; walk_m: number }
export interface Place { level: number; p: Pt }

export interface Spatial { plan: Plan; grids: WalkGrid[]; graph: RoomGraph }

/** Access rank: public 0 · occupant 1 · invited 2 · staff 3 (ACCESS_CLASSES order). */
export const accessRank = (a: AccessClass) => ACCESS_CLASSES.indexOf(a);
export const STAFF_RANK = ACCESS_CLASSES.length - 1;

/**
 * `dest`: room index of the goal itself, always enterable (an agenda goal is its own invitation, A); −1 = none. `groups`: the
 * actor's access groups beyond its class as a bit mask (plan/access.ts `groupMask`; §1.4, step 3); absent = a legacy actor.
 */
export interface RouteOpts { access: number; no_stair: boolean; dest?: number; vertical?: 'stair' | 'elevator'; groups?: number }
export const ANY: RouteOpts = { access: STAFF_RANK, no_stair: false };
const NONE = new Uint8Array(0);

/**
 * Route planner with the §7 cache (key: levels + from/to cells + options). Door edges are costed by centroid distance at
 * walking speed (A: a graph-level estimate; the grid path is exact within a level); link edges carry their time cost.
 */
export class Router {
  private adj = new Map<string, { to: string; cost: number; edge: GraphEdge }[]>();
  private cache = new Map<string, Route | null>();
  private forbidden = new Map<string, Uint8Array>();
  private roomIndex: Map<string, number>;
  /** Group mask of each room (§1.4; `admits` as a bit test). */
  private roomMasks: Int32Array;
  private sp: Spatial;
  private walkMps: number;
  private stairMps: number;
  /** Steps / ramp thresholds per level (segment + crossing), and the steps ids (a no-stair actor never takes them). */
  private held: Held[][];
  private stepsIds: Set<string>;

  constructor(sp: Spatial, walkMps: number, stairMps: number) {
    this.sp = sp; this.walkMps = walkMps; this.stairMps = stairMps;
    this.roomIndex = new Map(sp.plan.rooms.map((r, i) => [r.id, i]));
    this.roomMasks = Int32Array.from(sp.plan.rooms, (r) => roomMask(r));
    const cent = new Map(sp.plan.rooms.map((r) => [r.id, centroid(r.polygon)]));
    const kind = new Map(sp.graph.nodes.map((n) => [n.id, n.kind]));
    this.held = sp.plan.levels.map((l) => sp.plan.doors.filter((d) => d.level === l.id).flatMap((d): Held[] => {
      const c = resolveThreshold(d).crossing;
      return c ? [{ id: d.id, seg: d.segment, mode: c.mode, length_m: c.length_m, speed_factor: c.speed_factor }] : [];
    }));
    this.stepsIds = new Set(sp.plan.doors.filter((d) => d.kind === 'steps').map((d) => d.id));
    for (const e of sp.graph.edges) {
      if (kind.get(e.a) === 'outside' || kind.get(e.b) === 'outside') continue; // actors never route through "outside"
      const cost = (e.cost_s ?? (e.kind === 'door' ? dist(cent.get(e.a)!, cent.get(e.b)!) / walkMps : 0)) + (e.hold_s ?? 0);
      (this.adj.get(e.a) ?? this.adj.set(e.a, []).get(e.a)!).push({ to: e.b, cost, edge: e });
      (this.adj.get(e.b) ?? this.adj.set(e.b, []).get(e.b)!).push({ to: e.a, cost, edge: e });
    }
  }

  clearCache() { this.cache.clear(); }

  /** Group mask of a room (§1.4; plan/access.ts `roomMask`). */
  roomMask(i: number): number { return this.roomMasks[i]; }

  /** The walk grid an actor uses on a level: a no-stair (wheelchair) actor never takes steps (§1.2). */
  private gridFor(level: number, opts: RouteOpts) {
    const g = this.sp.grids[level];
    return opts.no_stair && g.noSteps ? g.noSteps : g;
  }

  roomOf(level: number, p: Pt): number {
    const g = this.sp.grids[level], c = cellOf(g, p);
    return c < 0 ? -1 : g.room[c];
  }

  /**
   * Rooms the actor may not enter (§1.4 `admits`: the room's groups and the actor's groups do not intersect) except the
   * origin and `dest` rooms (an actor may always leave where it is); null = none. A legacy actor holds exactly {its class},
   * so this is the ladder `room.access rank > actor rank` (gate `access.groups_reproduce_legacy_ladder`).
   */
  forbiddenFor(access: number, origin = -1, dest = -1, groups = 0): Uint8Array | null {
    const key = `${access}:${origin}:${dest}:${groups}`;
    let m = this.forbidden.get(key);
    if (m === undefined) {
      const mine = (1 << access) | groups;
      const f = new Uint8Array(this.sp.plan.rooms.length);
      let any = false;
      this.sp.plan.rooms.forEach((_, i) => { if (i !== dest && i !== origin && (this.roomMasks[i] & mine) === 0) { f[i] = 1; any = true; } });
      m = any ? f : NONE;
      this.forbidden.set(key, m);
    }
    return m === NONE ? null : m;
  }

  route(from: Place, to: Place, opts: RouteOpts = ANY): Route | null {
    const gf = this.sp.grids[from.level], gt = this.sp.grids[to.level];
    const key = `${from.level}:${cellOf(gf, from.p)}:${to.level}:${cellOf(gt, to.p)}:${opts.access}:${opts.no_stair ? 1 : 0}:${opts.dest ?? -1}:${opts.vertical ?? 'any'}:${opts.groups ?? 0}`;
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    const r = this.compute(from, to, opts);
    this.cache.set(key, r);
    return r;
  }

  /** Room-graph cost [s] between two rooms under the options (the §9 "graph distance"); Infinity if unreachable. */
  graphCost(fromRoom: number, toRoom: number, opts: RouteOpts = ANY): number {
    if (fromRoom === toRoom) return 0;
    const rooms = this.sp.plan.rooms;
    return this.dijkstra(rooms[fromRoom].id, rooms[toRoom].id, opts)?.cost ?? Infinity;
  }

  private walk(level: number, a: Pt, b: Pt, opts: RouteOpts): Leg[] | null {
    const polyline = findPath(this.gridFor(level, opts), a, b, this.forbiddenFor(opts.access, this.roomOf(level, a), opts.dest ?? -1, opts.groups ?? 0) ?? undefined);
    if (!polyline) return null;
    return this.held[level].length ? this.splitAtCrossings(level, polyline) : [{ kind: 'walk', level, polyline, length_m: polylineLength(polyline) }];
  }

  /**
   * Split a walk at every steps / ramp threshold it crosses (a strict side change through the segment): walk to the
   * crossing point, the crossing leg, walk on from it. A walk that only starts or ends on a threshold (an entrance on
   * steps) crosses nothing there (A). No crossing: the single walk leg, unchanged.
   */
  private splitAtCrossings(level: number, pts: Pt[]): Leg[] {
    const cuts: { k: number; t: number; at: Pt; h: Held }[] = [];
    for (const h of this.held[level]) {
      const [q1, q2] = h.seg, ux = q2[0] - q1[0], uy = q2[1] - q1[1], L = Math.hypot(ux, uy);
      const side = (p: Pt) => { const c = ux * (p[1] - q1[1]) - uy * (p[0] - q1[0]); return Math.abs(c) <= 1e-9 * L ? 0 : Math.sign(c); };
      let prev = side(pts[0]);
      for (let k = 0; k + 1 < pts.length; k++) {
        const p = pts[k], q = pts[k + 1], sq = side(q);
        if (sq === 0) {
          // Ends on the line: a crossing at this vertex when it is on the segment and the walk goes on to the other side.
          let next = 0;
          for (let j = k + 2; j < pts.length && next === 0; j++) next = side(pts[j]);
          if (prev !== 0 && next === -prev && distPointSeg(q, h.seg) <= 1e-9) cuts.push({ k, t: 1, at: q, h });
          continue;
        }
        if (prev !== 0 && sq === -prev && side(p) !== 0 && segIntersect([p, q], h.seg)) {
          const den = (q[0] - p[0]) * uy - (q[1] - p[1]) * ux;
          const t = ((q1[0] - p[0]) * uy - (q1[1] - p[1]) * ux) / den;
          cuts.push({ k, t, at: [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])], h });
        }
        prev = sq;
      }
    }
    if (!cuts.length) return [{ kind: 'walk', level, polyline: pts, length_m: polylineLength(pts) }];
    cuts.sort((x, y) => x.k - y.k || x.t - y.t);
    const legs: Leg[] = [];
    let cur: Pt[] = [pts[0]], ci = 0;
    const same = (a: Pt, b: Pt) => a[0] === b[0] && a[1] === b[1];
    for (let k = 0; k + 1 < pts.length; k++) {
      for (; ci < cuts.length && cuts[ci].k === k; ci++) {
        const c = cuts[ci];
        if (!same(cur[cur.length - 1], c.at) || cur.length < 2) cur.push(c.at);
        legs.push({ kind: 'walk', level, polyline: cur, length_m: polylineLength(cur) });
        const v = c.h.mode === 'steps' ? this.stairMps : this.walkMps * c.h.speed_factor;
        legs.push({ kind: c.h.mode, threshold: c.h.id, level, at: c.at, length_m: c.h.length_m, speed_factor: c.h.speed_factor, duration_s: c.h.length_m / v });
        cur = [c.at];
      }
      if (!same(cur[cur.length - 1], pts[k + 1])) cur.push(pts[k + 1]);
    }
    if (cur.length < 2) cur.push(cur[0]);
    legs.push({ kind: 'walk', level, polyline: cur, length_m: polylineLength(cur) });
    return legs;
  }

  private compute(from: Place, to: Place, opts: RouteOpts): Route | null {
    if (from.level === to.level) {
      const w = this.walk(from.level, from.p, to.p, opts);
      return w && { legs: w, walk_m: w.reduce((s, l) => s + (l.kind === 'walk' ? l.length_m : 0), 0) };
    }
    const ri = this.roomOf(from.level, from.p), rj = this.roomOf(to.level, to.p);
    if (ri < 0 || rj < 0) return null;
    const path = this.dijkstra(this.sp.plan.rooms[ri].id, this.sp.plan.rooms[rj].id, opts)?.edges;
    if (!path) return null;
    const legs: Leg[] = [];
    let cur: Place = from;
    for (const e of path) {
      if (e.kind !== 'stair' && e.kind !== 'elevator' && e.kind !== 'ramp') continue;
      const link = this.sp.plan.vertical_links.find((v) => v.id === e.via)!;
      const stopOf = (node: string) => link.stops.find((s) => node === `stop:${link.id}:${s.level}`)!;
      // Walk to the stop on the current level, ride/climb, continue from the far stop.
      const order = [e.a, e.b].map(stopOf);
      const [sa, sb] = this.levelOf(order[0].level) === cur.level ? order : [order[1], order[0]];
      const w = this.walk(cur.level, cur.p, sa.point, opts);
      if (!w) return null;
      legs.push(...w);
      const to_level = this.levelOf(sb.level);
      const length_m = link.type === 'stair' ? link.stair!.length_m : 0;
      // Stair: nominal climb (the sim moves by distance at the actor's stair speed). Elevator: door cycle + travel; the wait is measured at the stop (P4).
      const duration_s = link.type === 'stair' ? length_m / this.stairMps : e.cost_s! - (e.wait_s ?? 0);
      if (link.type === 'ramp') {
        const r = link.ramp!;
        legs.push({ kind: 'ramp-link', link: link.id, from_level: cur.level, to_level, from: sa.point, to: sb.point, duration_s: r.length_m / (this.walkMps*r.speed_factor), length_m: r.length_m, speed_factor: r.speed_factor });
      } else legs.push({ kind: link.type, link: link.id, from_level: cur.level, to_level, from: sa.point, to: sb.point, duration_s, length_m });
      cur = { level: to_level, p: sb.point };
    }
    const last = this.walk(cur.level, cur.p, to.p, opts);
    if (!last) return null;
    legs.push(...last);
    return { legs, walk_m: legs.reduce((s, l) => s + (l.kind === 'walk' ? l.length_m : 0), 0) };
  }

  private levelOf(id: string) { return this.sp.plan.levels.findIndex((l) => l.id === id); }

  /** Edge sequence + cost of the cheapest node path, or null. Ties broken by insertion order (deterministic). */
  private dijkstra(src: string, dst: string, opts: RouteOpts): { edges: GraphEdge[]; cost: number } | null {
    const forbidden = this.forbiddenFor(opts.access, this.roomIndex.get(src) ?? -1, opts.dest ?? -1, opts.groups ?? 0);
    const blocked = (node: string) => { const i = this.roomIndex.get(node); return i !== undefined && !!forbidden && forbidden[i] === 1; };
    if (blocked(src) || blocked(dst)) return null;
    const best = new Map<string, number>([[src, 0]]), prev = new Map<string, { from: string; edge: GraphEdge }>();
    const open: string[] = [src], done = new Set<string>();
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (best.get(open[i])! < best.get(open[bi])!) bi = i;
      const u = open.splice(bi, 1)[0];
      if (u === dst) break;
      if (done.has(u)) continue;
      done.add(u);
      for (const { to, cost, edge } of this.adj.get(u) ?? []) {
        if (opts.vertical && (edge.kind === 'stair' || edge.kind === 'elevator') && edge.kind !== opts.vertical) continue;
        if (opts.no_stair && (edge.kind === 'stair' || (edge.kind === 'door' && this.stepsIds.has(edge.via)))) continue;
        if (blocked(to)) continue;
        const c = best.get(u)! + cost;
        if (c < (best.get(to) ?? Infinity)) { best.set(to, c); prev.set(to, { from: u, edge }); open.push(to); }
      }
    }
    if (!best.has(dst)) return null;
    const out: GraphEdge[] = [];
    for (let n = dst; n !== src; n = prev.get(n)!.from) out.push(prev.get(n)!.edge);
    return { edges: out.reverse(), cost: best.get(dst)! };
  }
}
