// Routing (spec §7): room-graph search picks the vertical links, grid A* + string pulling walks each level.
// Phase 3: per-actor options — access class (rooms above the actor's class are impassable, §1.4) and no-stair (§2.1).
import { centroid, dist, type Pt } from '../geom';
import { ACCESS_CLASSES, type AccessClass, type Plan } from '../plan/schema';
import type { GraphEdge, RoomGraph } from '../spatial/graph';
import { cellOf, findPath, polylineLength, type WalkGrid } from '../spatial/grid';

export interface WalkLeg { kind: 'walk'; level: number; polyline: Pt[]; length_m: number }
export interface LinkLeg { kind: 'stair' | 'elevator'; link: string; from_level: number; to_level: number; from: Pt; to: Pt; duration_s: number; length_m: number }
export type Leg = WalkLeg | LinkLeg;
export interface Route { legs: Leg[]; walk_m: number }
export interface Place { level: number; p: Pt }

export interface Spatial { plan: Plan; grids: WalkGrid[]; graph: RoomGraph }

/** Access rank: public 0 · occupant 1 · invited 2 · staff 3 (ACCESS_CLASSES order). */
export const accessRank = (a: AccessClass) => ACCESS_CLASSES.indexOf(a);
export const STAFF_RANK = ACCESS_CLASSES.length - 1;

/** `dest`: room index of the goal itself, always enterable (an agenda goal is its own invitation, A); −1 = none. */
export interface RouteOpts { access: number; no_stair: boolean; dest?: number }
export const ANY: RouteOpts = { access: STAFF_RANK, no_stair: false };

/**
 * Route planner with the §7 cache (key: levels + from/to cells + options). Door edges are costed by centroid distance at
 * walking speed (A: a graph-level estimate; the grid path is exact within a level); link edges carry their time cost.
 */
export class Router {
  private adj = new Map<string, { to: string; cost: number; edge: GraphEdge }[]>();
  private cache = new Map<string, Route | null>();
  private forbidden = new Map<string, Uint8Array>();
  private roomIndex: Map<string, number>;
  private sp: Spatial;
  private walkMps: number;
  private stairMps: number;

  constructor(sp: Spatial, walkMps: number, stairMps: number) {
    this.sp = sp; this.walkMps = walkMps; this.stairMps = stairMps;
    this.roomIndex = new Map(sp.plan.rooms.map((r, i) => [r.id, i]));
    const cent = new Map(sp.plan.rooms.map((r) => [r.id, centroid(r.polygon)]));
    const kind = new Map(sp.graph.nodes.map((n) => [n.id, n.kind]));
    for (const e of sp.graph.edges) {
      if (kind.get(e.a) === 'outside' || kind.get(e.b) === 'outside') continue; // actors never route through "outside"
      const cost = e.cost_s ?? (e.kind === 'door' ? dist(cent.get(e.a)!, cent.get(e.b)!) / walkMps : 0);
      (this.adj.get(e.a) ?? this.adj.set(e.a, []).get(e.a)!).push({ to: e.b, cost, edge: e });
      (this.adj.get(e.b) ?? this.adj.set(e.b, []).get(e.b)!).push({ to: e.a, cost, edge: e });
    }
  }

  clearCache() { this.cache.clear(); }

  roomOf(level: number, p: Pt): number {
    const g = this.sp.grids[level], c = cellOf(g, p);
    return c < 0 ? -1 : g.room[c];
  }

  /** Rooms impassable for an access rank (room.access rank > actor rank) except the origin and `dest` rooms (an actor may always leave where it is); null = none. */
  forbiddenFor(access: number, origin = -1, dest = -1): Uint8Array | null {
    if (access >= STAFF_RANK) return null;
    const key = `${access}:${origin}:${dest}`;
    let m = this.forbidden.get(key);
    if (!m) {
      m = new Uint8Array(this.sp.plan.rooms.length);
      this.sp.plan.rooms.forEach((r, i) => { if (i !== dest && i !== origin && accessRank(r.access) > access) m![i] = 1; });
      this.forbidden.set(key, m);
    }
    return m;
  }

  route(from: Place, to: Place, opts: RouteOpts = ANY): Route | null {
    const gf = this.sp.grids[from.level], gt = this.sp.grids[to.level];
    const key = `${from.level}:${cellOf(gf, from.p)}:${to.level}:${cellOf(gt, to.p)}:${opts.access}:${opts.no_stair ? 1 : 0}:${opts.dest ?? -1}`;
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

  private walk(level: number, a: Pt, b: Pt, opts: RouteOpts): WalkLeg | null {
    const polyline = findPath(this.sp.grids[level], a, b, this.forbiddenFor(opts.access, this.roomOf(level, a), opts.dest ?? -1) ?? undefined);
    return polyline && { kind: 'walk', level, polyline, length_m: polylineLength(polyline) };
  }

  private compute(from: Place, to: Place, opts: RouteOpts): Route | null {
    if (from.level === to.level) {
      const w = this.walk(from.level, from.p, to.p, opts);
      return w && { legs: [w], walk_m: w.length_m };
    }
    const ri = this.roomOf(from.level, from.p), rj = this.roomOf(to.level, to.p);
    if (ri < 0 || rj < 0) return null;
    const path = this.dijkstra(this.sp.plan.rooms[ri].id, this.sp.plan.rooms[rj].id, opts)?.edges;
    if (!path) return null;
    const legs: Leg[] = [];
    let cur: Place = from;
    for (const e of path) {
      if (e.kind !== 'stair' && e.kind !== 'elevator') continue;
      const link = this.sp.plan.vertical_links.find((v) => v.id === e.via)!;
      const stopOf = (node: string) => link.stops.find((s) => node === `stop:${link.id}:${s.level}`)!;
      // Walk to the stop on the current level, ride/climb, continue from the far stop.
      const order = [e.a, e.b].map(stopOf);
      const [sa, sb] = this.levelOf(order[0].level) === cur.level ? order : [order[1], order[0]];
      const w = this.walk(cur.level, cur.p, sa.point, opts);
      if (!w) return null;
      legs.push(w);
      const to_level = this.levelOf(sb.level);
      const length_m = link.type === 'stair' ? link.stair!.length_m : 0;
      // Stair: nominal climb (the sim moves by distance at the actor's stair speed). Elevator: door cycle + travel; the wait is measured at the stop (P4).
      const duration_s = link.type === 'stair' ? length_m / this.stairMps : e.cost_s! - (e.wait_s ?? 0);
      legs.push({ kind: link.type, link: link.id, from_level: cur.level, to_level, from: sa.point, to: sb.point, duration_s, length_m });
      cur = { level: to_level, p: sb.point };
    }
    const last = this.walk(cur.level, cur.p, to.p, opts);
    if (!last) return null;
    legs.push(last);
    return { legs, walk_m: legs.reduce((s, l) => s + (l.kind === 'walk' ? l.length_m : 0), 0) };
  }

  private levelOf(id: string) { return this.sp.plan.levels.findIndex((l) => l.id === id); }

  /** Edge sequence + cost of the cheapest node path, or null. Ties broken by insertion order (deterministic). */
  private dijkstra(src: string, dst: string, opts: RouteOpts): { edges: GraphEdge[]; cost: number } | null {
    const forbidden = this.forbiddenFor(opts.access, this.roomIndex.get(src) ?? -1, opts.dest ?? -1);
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
        if (opts.no_stair && edge.kind === 'stair') continue;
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
