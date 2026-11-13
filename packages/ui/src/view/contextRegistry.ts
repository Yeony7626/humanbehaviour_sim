// Residential (not simulated), spec §11.8 W11: the drawing record of each opened stated plan, keyed by plan id (loaded plans
// drop `native_source`). Kept free of view imports so `transform.ts` (fit boxes) and `residentialContext.ts` (drawing) share it.
import { pointInPolygon, type Plan, type Pt } from '@behavior-sim/sim-core';
import { floorGroups, floorIndexOf } from './floors';

export interface ContextRecord {
  levels: string[];
  rooms: { id: string; level: string; label?: string; polygon: Pt[]; openToBelow?: boolean }[];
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
const explicitVoids = new Map<string, Map<string, boolean>>();

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Register the upper-volume section ids of an opened stated plan (raw plan.json); clears the entry when it has none. */
export function registerUpperVolumes(raw: unknown): void {
  if (!isObj(raw) || typeof raw.id !== 'string') return;
  const ids = new Set<string>();
  const flags = new Map<string, boolean>();
  for (const r of Array.isArray(raw.rooms) ? raw.rooms : []) {
    if (!isObj(r) || typeof r.id !== 'string') continue;
    if (r.reviewRole === 'upper-unit-volume' || (isObj(r.sourceUse) && r.sourceUse.kind === 'upper-unit-volume')) ids.add(r.id);
    if (isObj(r.sourceUse) && typeof r.sourceUse.openToBelow === 'boolean') flags.set(r.id, r.sourceUse.openToBelow);
  }
  if (ids.size) upperVolumeRegistry.set(raw.id, ids); else upperVolumeRegistry.delete(raw.id);
  if (flags.size) explicitVoids.set(raw.id, flags); else explicitVoids.delete(raw.id);
}

const NONE: ReadonlySet<string> = new Set();
const voidCache = new WeakMap<Plan, { ids: Set<string> | undefined; flags: Map<string, boolean> | undefined; out: Set<string> }>();
/**
 * Rooms of a plan drawn "open to below": registered upper-volume sections whose level is on another floor than their base
 * room's level (floors as `floorGroups` makes them). A section on a sibling split level of the same floor (L1 - Block 35 /
 * 37 / 43) is not a void; a section whose base room is not in the plan is drawn as before (A).
 */
export function openToBelow(plan: Plan): ReadonlySet<string> {
  const ids = upperVolumeRegistry.get(plan.id), flags = explicitVoids.get(plan.id);
  if (!ids && !flags) return NONE;
  const hit = voidCache.get(plan);
  if (hit && hit.ids === ids && hit.flags === flags) return hit.out;
  const byId = new Map(plan.rooms.map((r) => [r.id, r])), out = new Set<string>();
  for (const r of plan.rooms) {
    // W14 slab evidence is authoritative, including false. Older captures retain the floor-group fallback.
    if (flags?.has(r.id)) { if (flags.get(r.id)) out.add(r.id); continue; }
    if (!ids?.has(r.id) || !r.id.includes('@')) continue;
    const base = byId.get(r.id.split('@')[0]);
    if (!base) continue;
    const a = floorIndexOf(plan, r.level), b = floorIndexOf(plan, base.level);
    if (a >= 0 && b >= 0 && a !== b) out.add(r.id);
  }
  voidCache.set(plan, { ids, flags, out });
  return out;
}
// Context and open to below (owner 2026-11-06: "i do still see the residential lobby on level 2. it is part of residential
// and it is supposed to be marked as open to below"; spec §11.8 W11 "Context and open to below"). A residential-context
// section `<base>@<level>` on another floor (`floorGroups`) than its base room gets both marks: the context hatch and the
// open-to-below symbol, no wall of its own, no 3D slab or walls. Its base is usually context too (absent from the plan), so
// the base floor is read from the drawing record first, then from the plan's rooms.
const ctxVoidCache = new WeakMap<object, { reg: unknown; out: Set<string> }>();
/** Context room ids of a plan drawn with the open-to-below symbol as well as the hatch (empty when none). */
export function contextOpenToBelow(plan: Pick<Plan, 'id' | 'rooms'>): ReadonlySet<string> {
  const reg = contextRegistry.get(plan.id);
  if (!reg) return NONE;
  const hit = ctxVoidCache.get(plan);
  if (hit && hit.reg === reg) return hit.out;
  const levels = { levels: reg.levels } as Plan, out = new Set<string>();
  const levelOf = new Map<string, string>();
  for (const r of plan.rooms) levelOf.set(r.id, r.level);
  for (const r of reg.record.rooms) levelOf.set(r.id, r.level);
  // Stair and lift-shaft sections are vertical circulation, not upper volumes (A: the record carries no room role). A native
  // room is one when a piece holds a stop of a context stair, a piece is a rule-3 shaft, or a kept piece is a stair / shaft.
  const baseOf = (id: string) => id.split('@')[0];
  const vertical = new Set<string>();
  const stops = reg.record.links.filter((l) => l.type === 'stair').flatMap((l) => l.stops); // a lift stops in its lobby, not its shaft
  for (const r of reg.record.rooms) if (stops.some((s) => s.level === r.level && pointInPolygon(s.point, r.polygon))) vertical.add(baseOf(r.id));
  for (const x of reg.record.reasons) if (x.rule === 3) vertical.add(baseOf(x.id));
  for (const r of plan.rooms) if (r.tag === 'stair' || (r as { reviewRole?: string }).reviewRole === 'elevator-shaft') vertical.add(baseOf(r.id));
  for (const r of reg.record.rooms) {
    if (typeof r.openToBelow === 'boolean') { if (r.openToBelow) out.add(r.id); continue; }
    if (!r.id.includes('@') || vertical.has(baseOf(r.id))) continue;
    const base = levelOf.get(r.id.split('@')[0]);
    if (base === undefined) continue;
    const a = floorIndexOf(levels, r.level), b = floorIndexOf(levels, base);
    if (a >= 0 && b >= 0 && a !== b) out.add(r.id);
  }
  ctxVoidCache.set(plan, { reg, out });
  return out;
}

/** Whether this room of the plan is drawn open to below. */
export const isOpenToBelow = (plan: Plan, roomId: string): boolean => openToBelow(plan).has(roomId);
