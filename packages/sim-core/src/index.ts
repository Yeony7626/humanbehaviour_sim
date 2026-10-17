// Public API (spec §6). Phase 1: loadPlan, buildSpatial, staticMetrics.
import type { Plan } from './plan/schema';
import { buildGrid, type WalkGrid } from './spatial/grid';
import { buildGraph, type RoomGraph } from './spatial/graph';
import { buildVertical, STAIR_FREE_MPS, type VerticalLinks } from './spatial/vertical';

export * from './plan/schema';
export { loadPlan, isLoaderError } from './plan/loader';
export { matchLabel, PRESET_SYNONYMS } from './plan/synonyms';
export { staticMetrics, type StaticMetrics } from './metrics/static';
export { buildGrid, findPath, lineOfSight, reachable, cellOf, centre, polylineLength, DIRS, type WalkGrid } from './spatial/grid';
export type { RoomGraph, GraphEdge, GraphNode } from './spatial/graph';
export type { VerticalLinks } from './spatial/vertical';

/** Phase 1 subset of run config: only the fields spatial needs (full contract 2 lands in P2/P3). */
export interface SpatialConfig { walk_cell_m?: number; stair_free_mps?: number }

export function buildSpatial(plan: Plan, config: SpatialConfig = {}): { grids: WalkGrid[]; graph: RoomGraph; links: VerticalLinks[] } {
  const cell = config.walk_cell_m ?? 0.5;
  if (cell < 0.25 || cell > 0.5) throw new RangeError(`walk_cell_m ${cell} outside [0.25, 0.5]`);
  const { links, edges } = buildVertical(plan, config.stair_free_mps ?? STAIR_FREE_MPS);
  return { grids: plan.levels.map((l) => buildGrid(plan, l.id, cell)), graph: buildGraph(plan, edges), links };
}
