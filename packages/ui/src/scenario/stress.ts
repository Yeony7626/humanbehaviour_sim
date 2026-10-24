// Stress-test scenarios (spec §2.4 "Stress-test scenario hook", owner 2026-10-23, fidelity dial): a named overlay on
// existing run-config fields only, applied with the same merge as the robustness `variantConfig` (ab/robustness.ts).
// No new behaviour model and no new contract-2 field:
//   surge   → scenario.population_surge × surge (every population, arrivals scale with it);
//   trips_x → every parameters.intermediate.per_day entry × trips_x (rounded to 1e-6, as variantConfig);
//   occupancy_fraction (optional) → scenario.occupancy_fraction.
// A stress run has its own config.hash, so its own run set, cache entries and stages. One overlay is applied to both
// A/B sides, so trips_x can never differ between them (A); a different surge is refused by ab.requires_same_scenario.
// With no overlay selected the config is passed through untouched (Standard = today, byte for byte).
// Rare events are not built: a role-based participant selector would be a contract-2 addition (open, owner).
import { resolveConfig, type PartialRunConfig } from '@behavior-sim/sim-core';
import { merge, round } from '../ab/robustness';

export interface StressOverlay { id: string; name: string; surge: number; trips_x: number; occupancy_fraction?: number }

/** Presets (values A): "Busy day" = surge 1.3 and trips × 1.3 (the robustness upper trip factor). */
export const STRESS: readonly StressOverlay[] = [
  { id: 'busy-day', name: 'Busy day', surge: 1.3, trips_x: 1.3 },
];
export const stressById = (id: string | null | undefined): StressOverlay | null => STRESS.find((s) => s.id === id) ?? null;

/** The overlay in words, for the result chip: "Busy day: people × 1.3, trips × 1.3". */
export const stressText = (s: StressOverlay) =>
  `${s.name}: people × ${s.surge}, trips × ${s.trips_x}${s.occupancy_fraction !== undefined ? `, occupancy ${Math.round(100 * s.occupancy_fraction)} %` : ''}`;
/** The chip every stressed result carries. */
export const stressChip = (s: StressOverlay) => `stress scenario (A): ${stressText(s)}`;

/** The run config with the overlay applied; the input unchanged (and returned as is) when there is no overlay. */
export function applyStress(base: PartialRunConfig, s: StressOverlay | null): PartialRunConfig {
  if (!s) return base;
  const c = resolveConfig(structuredClone(base)), P = c.parameters;
  const over = {
    scenario: { population_surge: round(c.scenario.population_surge * s.surge), ...(s.occupancy_fraction !== undefined ? { occupancy_fraction: s.occupancy_fraction } : {}) },
    parameters: { intermediate: { per_day: Object.fromEntries(Object.entries(P.intermediate.per_day).map(([k, x]) => [k, round((x ?? 0) * s.trips_x)])) } },
  };
  return merge(base, over);
}
