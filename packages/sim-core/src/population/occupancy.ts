// Occupancy model (spec §8): N_r(h) = A_r × ρ_tag × s_tag,d(h) × k_meas × k_user; anchor population; Little's law; 62.1 ceilings.
import type { RunConfig } from '../config';
import { TAG_DEFAULTS, type ProgrammeTag, type Room } from '../plan/schema';
import { fraction } from './schedules';

/** ASHRAE 62.1 Table 6-1 ceilings [m²/p] (T5); tags without a row fall back to the NECB density (A). */
export const CEILING_M2_PER_PERSON: Partial<Record<ProgrammeTag, number>> = {
  meeting: 1.9, 'cafe-kitchen': 3.7, lobby: 9.3, reception: 3.1, 'open-plan': 18.6, cellular: 18.6, amenity: 3.7, 'elevator-lobby': 9.3,
  wc: 5, 'print-aux': 10, 'parcel-room': 10, // A: no 62.1 row; one fixture / station per 5–10 m²
};

export const isAnchor = (r: Room) => TAG_DEFAULTS[r.tag].role === 'anchor';

/** Peak density ρ_tag [p/m²] (room override else NECB tag default). */
export const density = (r: Room) => 1 / (r.density_m2_per_person ?? TAG_DEFAULTS[r.tag].density);

export const isOfficeAnchor = (r: Room) => r.tag === 'open-plan' || r.tag === 'cellular';

/**
 * Office day multiplier m_d (spec §8, §2.4): `day_type` "weekday" only; pre-hybrid `office_reshape` Mon / Fri (Tue–Thu 1.0,
 * T14), with `scenario.hybrid` the §2.1 `hybrid.day` set. 1 on weekends.
 */
export function dayMultiplier(c: RunConfig): number {
  if (c.scenario.day_type !== 'weekday') return 1;
  const d = c.scenario.weekday;
  if (c.scenario.hybrid) return c.parameters.hybrid.day[d] ?? 1;
  return d === 'mon' ? c.occupancy.office_reshape.mon : d === 'fri' ? c.occupancy.office_reshape.fri : 1;
}

/** k_meas of an anchor room: office anchors take the hybrid k_meas when `scenario.hybrid` is on, × m_d (spec §8 P_d). */
export function kMeas(r: Room, c: RunConfig): number {
  if (!isOfficeAnchor(r)) return c.occupancy.k_meas.default;
  return (c.scenario.hybrid ? c.parameters.hybrid.k_meas.default : c.occupancy.k_meas.default) * dayMultiplier(c);
}

/** Scenario multiplier applied to every population (occupancy_fraction × population_surge, A). */
export const scenarioFactor = (c: RunConfig) => c.scenario.occupancy_fraction * c.scenario.population_surge;

/**
 * Anchor population of a room at full presence: ⌊A_r × ρ × k_meas × k_user⌋ for offices; the CoV bedroom rule
 * (loader rule 8, `capacity`) for units — units are not density-driven (§8).
 */
export function anchorPopulation(r: Room, c: RunConfig): number {
  const k_user = c.occupancy.k_user[r.id] ?? 1;
  const base = r.tag === 'unit' ? r.capacity * k_user : r.area_m2 * density(r) * kMeas(r, c) * k_user;
  return Math.floor(base * scenarioFactor(c) + 1e-9);
}

/** Expected occupancy N_r(h) by the §8 formula (continuous, un-floored); units use the CoV capacity as A_r × ρ. */
export function expectedOccupancy(r: Room, c: RunConfig, hour: number): number {
  const k_user = c.occupancy.k_user[r.id] ?? 1;
  const peak = r.tag === 'unit' ? r.capacity * k_user : r.area_m2 * density(r) * kMeas(r, c) * k_user;
  return peak * scenarioFactor(c) * fraction(c, r.tag, hour);
}

/** Capacity ceiling at which a transient room refuses entry (§8, T5). */
export const ceilingCapacity = (r: Room) =>
  Math.max(1, Math.floor(r.area_m2 / (r.ceiling_m2_per_person ?? CEILING_M2_PER_PERSON[r.tag] ?? TAG_DEFAULTS[r.tag].density)));

/** Little's law N = λ × W (λ trips per second into the room, W dwell seconds per visit). */
export const littleOccupancy = (lambda_per_s: number, dwell_s: number) => lambda_per_s * dwell_s;
