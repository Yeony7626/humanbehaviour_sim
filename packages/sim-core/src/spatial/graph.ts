// Room adjacency graph: rooms, link stops and one outside node per entrance (spec §1.3 rules 2, 5).
import type { Plan } from '../plan/schema';
import { stopNode, type LinkEdge } from './vertical';

export interface GraphNode { id: string; kind: 'room' | 'outside' | 'stop'; level: string }
export interface GraphEdge { a: string; b: string; kind: 'door' | 'stop' | 'stair' | 'elevator'; via: string; cost_s?: number; wait_s?: number }
export interface RoomGraph { nodes: GraphNode[]; edges: GraphEdge[] }

export const outsideNode = (entranceId: string) => `outside:${entranceId}`;

export function buildGraph(plan: Plan, linkEdges: LinkEdge[]): RoomGraph {
  const nodes: GraphNode[] = plan.rooms.map((r) => ({ id: r.id, kind: 'room', level: r.level }));
  const edges: GraphEdge[] = [];
  for (const d of plan.doors) {
    const [a, b] = d.rooms;
    if (b !== 'outside') { edges.push({ a, b, kind: 'door', via: d.id }); continue; }
    // A door to outside joins the graph only through the entrance that uses it.
    for (const e of plan.entrances.filter((e) => e.door === d.id)) edges.push({ a, b: outsideNode(e.id), kind: 'door', via: d.id });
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
