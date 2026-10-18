// Contract 2 — run config (spec §2). Every field has a preset default; `resolveConfig` merges a partial over them.
import type { AccessClass, ProgrammeTag } from './plan/schema';
import type { PlannedEvent } from './events/types';
import { hashOf } from './hash';
import { DT_DEFAULT_S } from './clock';
import { PRESET_PROFILES } from './population/presets';

export type Preset = 'office' | 'residential' | 'mixed-use';
export type Posture = 'sitting' | 'standing';

/**
 * One agenda stop: a target id, or a point on a level. dwell_s overrides parameters.dwell_per_visit[room tag];
 * until_s (sim seconds) dwells until an absolute time instead (Phase 3 skeleton). exit: leave the building via the
 * actor's entrance and re-enter at until_s (the §8 lunch dip / residential day-out).
 */
export interface Goal { target?: string; level?: string; point?: [number, number]; dwell_s?: number; until_s?: number; posture?: Posture; exit?: boolean }

/**
 * Scripted actor (Phase 2, **A**): `population.actors` lists actors explicitly; the Phase 3 generator emits the same
 * shape when the list is empty. `entrance` defaults to the first plan entrance; `depart` defaults to true.
 */
export interface ScriptedActor {
  role?: 'occupant' | 'visitor' | 'staff';
  arrive_s: number;
  entrance?: string;
  agenda: Goal[];
  depart?: boolean;
  /** Fixed free speed [m/s]; when absent it is drawn from speed.free_mean/sd on the `movement` stream. */
  speed_mps?: number;
  /** Anchor room id (generator). */
  anchor?: string;
  /** Wheelchair / mobility-impaired: never routed via a stair (§2.1 `impaired_always_lift`). */
  impaired?: boolean;
  /** Initial access class; defaults by role from `profiles[]` (occupant / visitor → public / staff). */
  access?: AccessClass;
  /** Spontaneous intermediate trips (wc, cafe-kitchen, print-aux) drawn at run time; default true for occupants with an anchor. */
  trips?: boolean;
}

export interface Profile {
  role: 'occupant' | 'visitor' | 'staff'; share: number; mobility: { impaired_share: number }; speed_class: string;
  presence: { own: number; other: number; aux: number; out: number }; access: AccessClass; host_required: boolean;
}

export interface RunConfig {
  config_version: '1.0';
  id?: string;
  preset: Preset;
  parameters: {
    speed: { free_mean_mps: number; free_sd_mps: number; clip: [number, number]; impaired_stair_mps: number; age_sex_modifier: Record<string, number> };
    kladek: { v0: number; gamma: number; rho_jam: number };
    density: { corridor_cap: number; stair_cap: number; stair_admit: number };
    los: { walkway: Record<string, [number, number]>; stair: Record<string, [number, number]> };
    stair: { free_mps: number; free_sd_mps: number; los_factor: Record<string, number> };
    door: { rate_p_per_m_s: number; rate_impaired: number; rate_leaf_into_path: number; ceiling: number };
    lanes: { widths_m: Record<string, [number, number]> };
    elevator: {
      office: { interval_s: number; wait_fraction: [number, number]; up_peak_5min: number; lunch_5min: [number, number] };
      residential: { interval_s: number; awt_s: [number, number]; two_way_5min: [number, number] };
      boarding: { board_s: number; alight_s: number; door_open_s: number; door_close_s: number; travel_s_per_level: number };
      wait_factor: number;
    };
    vertical: { stair_share: { up: Record<string, number>; down: Record<string, number>; impaired_always_lift: boolean } };
    encounter: { r_m: number; T_s: number; facing_deg: number; p_recruit: number };
    dwell_per_visit: Partial<Record<ProgrammeTag, number>>;
    intermediate: { per_day: Partial<Record<ProgrammeTag, number>> };
    meeting: { duration_s: number; size: [number, number]; random_window: [number, number]; fixed_s: number };
  };
  profiles: Profile[];
  scenario: {
    day_type: 'weekday' | 'saturday' | 'sunday'; window: { start_s: number; end_s: number }; occupancy_fraction: number;
    levels_in_run: string[]; arrival_share: Record<string, number>; population_surge: number;
  };
  occupancy: {
    density_source: 'necb2020'; schedules: Record<string, { weekday: number[]; saturday: number[]; sunday: number[] }>;
    office_reshape: { peak_hours: [number, number]; mon: number; fri: number }; k_meas: { default: number; peak: number };
    k_user: Record<string, number>; ceiling_source: 'ashrae62.1';
  };
  /** Scripted actors / planned events; empty `actors` ⇒ the Phase 3 generator fills both. `max_actors` = population × 1.1. */
  population: { actors: ScriptedActor[]; events: PlannedEvent[]; max_actors?: number };
  run: {
    seed: number; dt_s: number; duration_s?: number; record_every_steps: number; batch_frames: number;
    keyframe_every_s: number; snapshot_every_s: number; snapshot_offset_s: number; event_manager: 'v1' | 'v2';
    headless: boolean; density_cell_m: number; walk_cell_m: number; vga_cell_m: number;
  };
}

type Deep<T> = { [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object ? Deep<T[K]> : T[K] };
export type PartialRunConfig = Deep<RunConfig> & { run: { seed: number } & Deep<RunConfig['run']> };

/** Defaults per spec §2.1–2.6 (sources cited there). */
export function defaultConfig(preset: Preset = 'office'): RunConfig {
  return {
    config_version: '1.0',
    preset,
    parameters: {
      speed: { free_mean_mps: 1.34, free_sd_mps: 0.26, clip: [0.5, 2.2], impaired_stair_mps: 0.33, age_sex_modifier: { mixed: 1.0 } }, // S1 S2 S7
      kladek: { v0: 1.34, gamma: 1.913, rho_jam: 5.4 }, // S4 S5
      density: { corridor_cap: 5.4, stair_cap: 3.4, stair_admit: 2.0 }, // S5 S9; stair_admit D: flow peak of the S6 factors
      los: {
        walkway: { A: [12, Infinity], B: [3.7, 12], C: [2.2, 3.7], D: [1.4, 2.2], E: [0.6, 1.4], F: [0, 0.6] }, // S6
        stair: { A: [1.9, Infinity], B: [1.6, 1.9], C: [1.1, 1.6], D: [0.7, 1.1], E: [0.5, 0.7], F: [0, 0.5] },
      },
      stair: { free_mps: 0.48, free_sd_mps: 0.16, los_factor: { A: 1, B: 0.95, C: 0.91, D: 0.83, E: 0.75, F: 0 } }, // S7 S6
      door: { rate_p_per_m_s: 2.25, rate_impaired: 2.0, rate_leaf_into_path: 2.2, ceiling: 3.1 }, // S8
      lanes: { widths_m: { '1': [0.5, 0.7], '2': [0.8, 1.1], '3': [1.2, 1.4] } }, // S9
      elevator: {
        office: { interval_s: 25, wait_fraction: [0.5, 0.6], up_peak_5min: 0.07, lunch_5min: [0.03, 0.05] }, // S10 S11
        residential: { interval_s: 60, awt_s: [25, 42], two_way_5min: [0.05, 0.08] }, // S12
        boarding: { board_s: 1.2, alight_s: 1.0, door_open_s: 2, door_close_s: 3, travel_s_per_level: 1.5 }, // S12; travel A
        wait_factor: 0.55, // D
      },
      vertical: { stair_share: { up: { '1': 0.5, '2': 0.2, '3+': 0 }, down: { '1': 0.6, '2': 0.3, '3+': 0 }, impaired_always_lift: true } }, // S10; A
      encounter: { r_m: 1.5, T_s: 20, facing_deg: 60, p_recruit: 0 }, // S41 S42 S38
      dwell_per_visit: { wc: 155, meeting: 3600, 'cafe-kitchen': 600, 'print-aux': 120, reception: 90, 'parcel-room': 120, amenity: 2700, lobby: 0 }, // T17 T15; rest A
      intermediate: { per_day: { wc: 3, 'cafe-kitchen': 2, 'print-aux': 1 } }, // A
      meeting: { duration_s: 3600, size: [3, 7], random_window: [32400, 41400], fixed_s: 50400 }, // S16
    },
    profiles: PRESET_PROFILES[preset],
    scenario: { day_type: 'weekday', window: { start_s: 25200, end_s: 68400 }, occupancy_fraction: 1, levels_in_run: [], arrival_share: {}, population_surge: 1 },
    occupancy: {
      density_source: 'necb2020', schedules: {}, office_reshape: { peak_hours: [14, 16], mon: 1.05, fri: 0.85 },
      k_meas: { default: 0.41, peak: 0.68 }, k_user: {}, ceiling_source: 'ashrae62.1',
    },
    population: { actors: [], events: [] },
    run: {
      seed: 0, dt_s: DT_DEFAULT_S, record_every_steps: 5, batch_frames: 20, keyframe_every_s: 60, snapshot_every_s: 3600,
      snapshot_offset_s: 450, event_manager: 'v1', headless: false, density_cell_m: 1.0, walk_cell_m: 0.5, vga_cell_m: 1.0,
    },
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function merge<T>(base: T, over: unknown): T {
  if (!isObj(base) || !isObj(over)) return (over === undefined ? base : over) as T;
  const out: Record<string, unknown> = { ...base };
  for (const k of Object.keys(over)) out[k] = merge((base as Record<string, unknown>)[k], over[k]);
  return out as T;
}

/** Partial config over the preset defaults. `run.seed` is required (spec §2.6). Throws RangeError on invalid run control. */
export function resolveConfig(partial: PartialRunConfig): RunConfig {
  const c = merge(defaultConfig(partial.preset ?? 'office'), partial);
  if (partial.profiles) c.profiles = partial.profiles as Profile[]; // arrays replace, never merge by index
  if (!Number.isInteger(c.run.seed) || c.run.seed < 0 || c.run.seed > 0xffffffff) throw new RangeError('run.seed must be a uint32');
  if (!(c.run.dt_s > 0)) throw new RangeError('run.dt_s must be > 0');
  if (c.run.walk_cell_m < 0.25 || c.run.walk_cell_m > 0.5) throw new RangeError(`run.walk_cell_m ${c.run.walk_cell_m} outside [0.25, 0.5]`);
  if (!Number.isInteger(c.run.record_every_steps) || c.run.record_every_steps < 1) throw new RangeError('run.record_every_steps must be an integer ≥ 1');
  c.run.duration_s ??= c.scenario.window.end_s - c.scenario.window.start_s;
  return c;
}

/**
 * SHA-256 of the canonical JSON (sorted keys, no whitespace) of the resolved config with `run.seed` left out — spec §2.6
 * (owner 2026-10-18, question (j) option 1): runs of one config over N seeds share a hash; the run record keeps the seed
 * in its own field (§4).
 */
export function configHash(c: RunConfig): string {
  const { seed: _seed, ...run } = c.run;
  return hashOf({ ...c, run });
}
