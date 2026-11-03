import type { Plan } from '../plan/schema';
import { buildGrid, type WalkGrid } from './grid';
import { buildGraph, type RoomGraph } from './graph';
import { buildVertical, ELEVATOR_TIMING_DEFAULT, STAIR_FREE_MPS, type ElevatorTiming, type VerticalLinks } from './vertical';

/** Subset of run config that spatial needs (full contract 2 is `RunConfig` in config.ts). */
export interface SpatialConfig { walk_cell_m?: number; stair_free_mps?: number; elevator?: ElevatorTiming; /** Mean free walking speed (steps / ramp route cost, §1.2). */ walk_mps?: number }

export function buildSpatial(plan: Plan, config: SpatialConfig = {}): { grids: WalkGrid[]; graph: RoomGraph; links: VerticalLinks[] } {
  const cell = config.walk_cell_m ?? 0.5;
  if (cell < 0.25 || cell > 0.5) throw new RangeError(`walk_cell_m ${cell} outside [0.25, 0.5]`);
  const stair = config.stair_free_mps ?? STAIR_FREE_MPS;
  const { links, edges } = buildVertical(plan, stair, config.elevator ?? ELEVATOR_TIMING_DEFAULT, config.walk_mps);
  const opts = { walk_mps: config.walk_mps, stair_mps: stair };
  const grids = plan.levels.map((l) => {
    const g = buildGrid(plan, l.id, cell, opts);
    // A wheelchair actor never takes steps (§1.2): a second grid with the level's steps closed, only where it has steps.
    if (plan.doors.some((d) => d.level === l.id && d.kind === 'steps')) g.noSteps = buildGrid(plan, l.id, cell, { ...opts, closeSteps: true });
    return g;
  });
  return { grids, graph: buildGraph(plan, edges, { walk_mps: config.walk_mps, stair_mps: stair }), links };
}
