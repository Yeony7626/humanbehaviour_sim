// Residential (not simulated), spec §11.8 W11: the drawing record of each opened stated plan, keyed by plan id (loaded plans
// drop `native_source`). Kept free of view imports so `transform.ts` (fit boxes) and `residentialContext.ts` (drawing) share it.
import type { Plan, Pt } from '@behavior-sim/sim-core';
import { floorGroups } from './floors';

export interface ContextRecord {
  levels: string[];
  rooms: { id: string; level: string; label?: string; polygon: Pt[] }[];
  doors: { id: string; level: string; kind?: string; segment: [Pt, Pt] }[];
  links: { id: string; type: string; stops: { level: string; point: Pt }[] }[];
  entrances: string[];
  reasons: { id: string; rule: number; evidence: string }[];
}

export const contextRegistry = new Map<string, { record: ContextRecord; levels: Plan['levels'] }>();

/**
 * The context levels drawn with `level` on this plan: the level itself, plus the members of its floor that this plan object
 * does not hold (a `floorsOf` copy relabels split members to the first member's level).
 */
export function contextMembers(plan: Pick<Plan, 'id' | 'levels'>, level: string): string[] {
  const reg = contextRegistry.get(plan.id);
  if (!reg) return [];
  const group = floorGroups({ levels: reg.levels } as Plan).find((f) => f.members.includes(level));
  return (group?.members ?? [level]).filter((m) => m === level || !plan.levels.some((l) => l.id === m));
}

/** Context room outlines drawn with these levels (empty when the plan has no registered record). */
export function contextOutlines(plan: Pick<Plan, 'id' | 'levels'>, levels: readonly string[]): Pt[][] {
  const reg = contextRegistry.get(plan.id);
  if (!reg) return [];
  const want = new Set(levels.flatMap((l) => contextMembers(plan, l)));
  return reg.record.rooms.filter((r) => want.has(r.level)).map((r) => r.polygon);
}
