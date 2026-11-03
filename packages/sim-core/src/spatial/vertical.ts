// Vertical links as graph nodes (spec §7): one node per stop; stair / elevator edges with time costs.
import { defaultConfig } from '../config';
import type { Plan, VerticalLink } from '../plan/schema';

export const STAIR_FREE_MPS = 0.48; // along slope, S7 (run config parameters.stair.free_mps)

/** Elevator timings from the run config; a plan link's own values win (spec §2.1, §7). */
export interface ElevatorTiming { interval_s: number; wait_factor: number; door_open_s: number; door_close_s: number; travel_s_per_level: number }

const D = defaultConfig('office').parameters.elevator;
export const ELEVATOR_TIMING_DEFAULT: ElevatorTiming = { interval_s: D.office.interval_s, wait_factor: D.wait_factor, ...D.boarding };

export interface LinkEdge { a: string; b: string; kind: 'stair' | 'elevator' | 'ramp'; via: string; cost_s: number; /** Expected elevator wait inside cost_s (wait_factor × interval); the sim measures the real wait (P4). */ wait_s?: number }
export interface VerticalLinks { link: VerticalLink; stop_nodes: string[] }

export const stopNode = (linkId: string, level: string) => `stop:${linkId}:${level}`;

export function buildVertical(plan: Plan, stairFreeMps = STAIR_FREE_MPS, timing: ElevatorTiming = ELEVATOR_TIMING_DEFAULT, walkMps = 1.34): { links: VerticalLinks[]; edges: LinkEdge[] } {
  const order = new Map(plan.levels.map((l, i) => [l.id, i]));
  const links: VerticalLinks[] = [], edges: LinkEdge[] = [];
  for (const link of plan.vertical_links) {
    const nodes = link.stops.map((s) => stopNode(link.id, s.level));
    links.push({ link, stop_nodes: nodes });
    const e = link.elevator;
    for (let i = 0; i < nodes.length; i++)
      for (let k = i + 1; k < nodes.length; k++) {
        // Elevator: expected wait (wait_factor × interval, D) + door cycle + travel per level (§7).
        const wait_s = link.type !== 'elevator' ? 0 : timing.wait_factor * (e!.interval_s ?? timing.interval_s);
        const cost_s = link.type === 'ramp' ? link.ramp!.length_m / (walkMps * link.ramp!.speed_factor) : link.type === 'stair'
          ? link.stair!.length_m / stairFreeMps
          : wait_s + (e!.door_open_s ?? timing.door_open_s) + (e!.door_close_s ?? timing.door_close_s)
            + (e!.travel_s_per_level ?? timing.travel_s_per_level) * Math.abs(order.get(link.stops[i].level)! - order.get(link.stops[k].level)!);
        edges.push({ a: nodes[i], b: nodes[k], kind: link.type, via: link.id, cost_s, wait_s });
      }
  }
  return { links, edges };
}
