// Vertical links as graph nodes (spec §7): one node per stop; stair / elevator edges with time costs.
import type { Plan, VerticalLink } from '../plan/schema';

export const STAIR_FREE_MPS = 0.48; // along slope, S7 (run config parameters.stair.free_mps)
export const ELEVATOR_WAIT_FACTOR = 0.55; // × interval, D (spec §7, §12)

export interface LinkEdge { a: string; b: string; kind: 'stair' | 'elevator'; via: string; cost_s: number }
export interface VerticalLinks { link: VerticalLink; stop_nodes: string[] }

export const stopNode = (linkId: string, level: string) => `stop:${linkId}:${level}`;

export function buildVertical(plan: Plan, stairFreeMps = STAIR_FREE_MPS): { links: VerticalLinks[]; edges: LinkEdge[] } {
  const order = new Map(plan.levels.map((l, i) => [l.id, i]));
  const links: VerticalLinks[] = [], edges: LinkEdge[] = [];
  for (const link of plan.vertical_links) {
    const nodes = link.stops.map((s) => stopNode(link.id, s.level));
    links.push({ link, stop_nodes: nodes });
    for (let i = 0; i < nodes.length; i++)
      for (let k = i + 1; k < nodes.length; k++) {
        const cost_s = link.type === 'stair'
          ? link.stair!.length_m / stairFreeMps
          : ELEVATOR_WAIT_FACTOR * link.elevator!.interval_s + link.elevator!.door_open_s + link.elevator!.door_close_s
            + link.elevator!.travel_s_per_level * Math.abs(order.get(link.stops[i].level)! - order.get(link.stops[k].level)!);
        edges.push({ a: nodes[i], b: nodes[k], kind: link.type, via: link.id, cost_s });
      }
  }
  return { links, edges };
}
