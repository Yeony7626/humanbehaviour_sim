import type { Plan } from '../plan/schema';
import { buildGrid, type WalkGrid } from './grid';
import { buildGraph, type RoomGraph } from './graph';
import { buildVertical, ELEVATOR_TIMING_DEFAULT, STAIR_FREE_MPS, type ElevatorTiming, type VerticalLinks } from './vertical';

/** Subset of run config that spatial needs (full contract 2 is `RunConfig` in config.ts). */
export interface SpatialConfig { walk_cell_m?: number; stair_free_mps?: number; elevator?: ElevatorTiming }

export function buildSpatial(plan: Plan, config: SpatialConfig = {}): { grids: WalkGrid[]; graph: RoomGraph; links: VerticalLinks[] } {
  const cell = config.walk_cell_m ?? 0.5;
  if (cell < 0.25 || cell > 0.5) throw new RangeError(`walk_cell_m ${cell} outside [0.25, 0.5]`);
  const { links, edges } = buildVertical(plan, config.stair_free_mps ?? STAIR_FREE_MPS, config.elevator ?? ELEVATOR_TIMING_DEFAULT);
  return { grids: plan.levels.map((l) => buildGrid(plan, l.id, cell)), graph: buildGraph(plan, edges), links };
}
