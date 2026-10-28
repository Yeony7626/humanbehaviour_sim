// Programme zones (spec §1.2 `zones[]` `programme`; owner 2026-10-22, D1–D10, step 3, D2). The loader writes nothing into a
// zone (§1.3 rule 15); defaults live in this derived view. A zone with a programme is a destination space (§9) in addition
// to its room; it inherits its room's access (no zone-level access in step 3, A).
import type { Plan, ProgrammeTag, Zone } from './schema';
import { placesOf } from './places';

export interface ResolvedZone extends Zone { capacity: number }

/** Defaults of a zone: a programme zone's capacity is its places count (§1.2); other zones keep a stated capacity or ∞. */
export function resolveZone(plan: Plan, zone: Zone): ResolvedZone {
  const capacity = zone.capacity ?? (zone.programme ? Math.max(1, placesOf(plan, { kind: 'zone', id: zone.id }).length) : Infinity);
  return { ...zone, capacity };
}

/** The programme zones of a plan (zones that are destination spaces), in file order. */
export const programmeZones = (plan: Plan, tag?: ProgrammeTag): Zone[] => plan.zones.filter((z) => z.programme !== undefined && (tag === undefined || z.programme === tag));
