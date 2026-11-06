// Residential (not simulated), spec §11.8 W11: the drawing record of each opened stated plan, keyed by plan id (loaded plans
// drop `native_source`). Kept free of view imports so `transform.ts` (fit boxes) and `residentialContext.ts` (drawing) share it.
import type { Plan, Pt } from '@behavior-sim/sim-core';
import { floorGroups, floorIndexOf } from './floors';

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

// Open to below (owner 2026-11-06, Snowdon L2 over double-height Commercial/Retail 109: "you should show it as open to
// below"). The upper-volume sections of an imported plan (`reviewRole` / `sourceUse.kind` "upper-unit-volume", ids
// `<base>@<level>`) lose that role when the plan loads, so their ids are kept here by plan id, registered with the context.
export const upperVolumeRegistry = new Map<string, Set<string>>();

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Register the upper-volume section ids of an opened stated plan (raw plan.json); clears the entry when it has none. */
export function registerUpperVolumes(raw: unknown): void {
  if (!isObj(raw) || typeof raw.id !== 'string') return;
  const ids = new Set<string>();
  for (const r of Array.isArray(raw.rooms) ? raw.rooms : []) {
    if (!isObj(r) || typeof r.id !== 'string') continue;
    if (r.reviewRole === 'upper-unit-volume' || (isObj(r.sourceUse) && r.sourceUse.kind === 'upper-unit-volume')) ids.add(r.id);
  }
  if (ids.size) upperVolumeRegistry.set(raw.id, ids); else upperVolumeRegistry.delete(raw.id);
}

const NONE: ReadonlySet<string> = new Set();
const voidCache = new WeakMap<Plan, { ids: Set<string>; out: Set<string> }>();
/**
 * Rooms of a plan drawn "open to below": registered upper-volume sections whose level is on another floor than their base
 * room's level (floors as `floorGroups` makes them). A section on a sibling split level of the same floor (L1 - Block 35 /
 * 37 / 43) is not a void; a section whose base room is not in the plan is drawn as before (A).
 */
export function openToBelow(plan: Plan): ReadonlySet<string> {
  const ids = upperVolumeRegistry.get(plan.id);
  if (!ids) return NONE;
  const hit = voidCache.get(plan);
  if (hit && hit.ids === ids) return hit.out;
  const byId = new Map(plan.rooms.map((r) => [r.id, r])), out = new Set<string>();
  for (const r of plan.rooms) {
    if (!ids.has(r.id) || !r.id.includes('@')) continue;
    const base = byId.get(r.id.split('@')[0]);
    if (!base) continue;
    const a = floorIndexOf(plan, r.level), b = floorIndexOf(plan, base.level);
    if (a >= 0 && b >= 0 && a !== b) out.add(r.id);
  }
  voidCache.set(plan, { ids, out });
  return out;
}
/** Whether this room of the plan is drawn open to below. */
export const isOpenToBelow = (plan: Plan, roomId: string): boolean => openToBelow(plan).has(roomId);
