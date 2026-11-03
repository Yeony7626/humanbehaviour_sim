// Room adjacency graph: rooms, link stops and one outside node per entrance (spec §1.3 rules 2, 5).
import type { Plan } from '../plan/schema';
import { isPassable, resolveThreshold } from '../plan/thresholds';
import { stopNode, type LinkEdge } from './vertical';

export interface GraphNode { id: string; kind: 'room' | 'outside' | 'stop'; level: string }
/** `hold_s`: a steps / ramp threshold's traversal time at the nominal speed, added to the edge cost (§1.2; absent otherwise). */
export interface GraphEdge { a: string; b: string; kind: 'door' | 'stop' | 'stair' | 'elevator' | 'ramp'; via: string; cost_s?: number; wait_s?: number; hold_s?: number }
export interface RoomGraph { nodes: GraphNode[]; edges: GraphEdge[] }

export const outsideNode = (entranceId: string) => `outside:${entranceId}`;

export function buildGraph(plan: Plan, linkEdges: LinkEdge[], speeds: { walk_mps?: number; stair_mps?: number } = {}): RoomGraph {
  const nodes: GraphNode[] = plan.rooms.map((r) => ({ id: r.id, kind: 'room', level: r.level }));
  const edges: GraphEdge[] = [];
  // Edges are the passable thresholds (door, opening, steps, ramp; §1.3 rule 2 as generalised) plus link stops.
  for (const d of plan.doors) {
    if (!isPassable(d)) continue;
    const [a, b] = d.rooms;
    const c = resolveThreshold(d).crossing;
    const hold = c ? { hold_s: c.mode === 'steps' ? c.length_m / (speeds.stair_mps ?? 0.48) : c.length_m / ((speeds.walk_mps ?? 1.34) * c.speed_factor) } : {};
    if (b !== 'outside') { edges.push({ a, b, kind: 'door', via: d.id, ...hold }); continue; }
    // A door to outside joins the graph only through the entrance that uses it.
    for (const e of plan.entrances.filter((e) => e.door === d.id)) edges.push({ a, b: outsideNode(e.id), kind: 'door', via: d.id, ...hold });
  }
  for (const v of plan.vertical_links)
    for (const s of v.stops) {
      nodes.push({ id: stopNode(v.id, s.level), kind: 'stop', level: s.level });
      edges.push({ a: s.room, b: stopNode(v.id, s.level), kind: 'stop', via: v.id });
    }
  edges.push(...linkEdges);
  for (const e of plan.entrances) {
    nodes.push({ id: outsideNode(e.id), kind: 'outside', level: e.level });
    if (!e.vertical_link) continue;
    // A promoted typical-floor entrance serves every stop of its link; a declared one serves the stop on its level.
    const link = plan.vertical_links.find((v) => v.id === e.vertical_link)!;
    for (const s of link.stops.filter((s) => e.auto_generated || s.level === e.level))
      edges.push({ a: outsideNode(e.id), b: stopNode(link.id, s.level), kind: 'stop', via: link.id });
  }
  return { nodes, edges };
}
