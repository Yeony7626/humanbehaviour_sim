// Contract 2 — run config (spec §2). Every field has a preset default; `resolveConfig` merges a partial over them.
import type { AccessClass, ProgrammeTag } from './plan/schema';
import type { PlannedEvent } from './events/types';
import { hashOf } from './hash';
import { DT_DEFAULT_S } from './clock';
import { LIBRARY } from './programmes/library';
import type { ProgrammeLibrary } from './programmes/types';
import { dwellOf, num, pair, paramOf, activityOf, presetProfiles, residentialBlock } from './programmes/views';
import { checkGaze, defaultGaze, type GazeConfig } from './metrics/gazeConfig';

export type Preset = 'office' | 'residential' | 'mixed-use';
export type Posture = 'sitting' | 'standing';

/** Stated-only bounded generated office day; times for arrivals are absolute clock seconds. */
export interface OfficeDayConfig {
  work_s: [number, number]; lunch_s: [number, number];
  arrival_window_s: [number, number]; rush_window_s: [number, number]; rush_share: number;
}

/**
 * One agenda stop: a target id, or a point on a level. dwell_s overrides parameters.dwell_per_visit[room tag];
 * until_s (sim seconds) dwells until an absolute time instead (Phase 3 skeleton). exit: leave the building via the
 * actor's entrance and re-enter at until_s (the §8 lunch dip / residential day-out).
 */
export interface Goal {
  target?: string; level?: string; point?: [number, number]; dwell_s?: number; until_s?: number; posture?: Posture; exit?: boolean;
  /** Visitor wait (§9): dwell here until the host (`ScriptedActor.host`) collects, or for dwell_s if the host cannot come. */
  collect?: boolean;
  /**
   * Step 3 (§9 residential activities): the §9 activity id of a residential trip. A goal with `activity` and neither `target`
   * nor `point` goes to the nearest feasible space of the activity's destination tag, chosen at run time.
   */
  activity?: string;
  /** Step 3 (laundry visits, A): scheduled dwell start (sim s); an earlier arrival waits at the place and the dwell runs from here. */
  at_s?: number;
  /** §9.1 C2 (owner 2026-11-03): this exit is an out-of-building lunch; on re-entry the sim writes its `event` record. */
  lunch?: boolean;
}

/**
 * Scripted actor (Phase 2, **A**): `population.actors` lists actors explicitly; the Phase 3 generator emits the same
 * shape when the list is empty. `entrance` defaults to the first plan entrance; `depart` defaults to true.
 */
export interface ScriptedActor {
  /** `customer` (§11.8 W5): a public-room customer (access public, no profile). */
  role?: 'occupant' | 'visitor' | 'staff' | 'customer';
  arrive_s: number;
  entrance?: string;
  /** §11.8 W5 (A): the entrance of the final departure when it differs from `entrance` (a customer leaves by the nearest one). */
  leave_by?: string;
  agenda: Goal[];
  depart?: boolean;
  /** Fixed free speed [m/s]; when absent it is drawn from speed.free_mean/sd on the `movement` stream. */
  speed_mps?: number;
  /** Anchor room id (generator). */
  anchor?: string;
  /** Wheelchair / mobility-impaired: never routed via a stair (§2.1 `impaired_always_lift`). */
  impaired?: boolean;
  /** Explicit lift-only preference, without inferring a mobility impairment or a population fraction. */
  always_lift?: boolean;
  /** Initial access class; defaults by role from `profiles[]` (occupant / visitor → public / staff). */
  access?: AccessClass;
  /** Spontaneous intermediate trips (wc, cafe-kitchen, print-aux) drawn at run time; default true for occupants with an anchor. */
  trips?: boolean;
  /** Visitor (generator, §9): actor id of the host who collects it at its `collect` goal. */
  host?: number;
  /** Step 3 (§9): the §9 id of a residential visitor or courier (a new actor, ids after every legacy actor, §5). */
  activity?: string;
  /** Step 3 (§1.4 actor groups): the library population of the actor (absent = by its anchor / role). */
  population?: string;
  /** Step 3 (§1.4): room ids the actor holds an invitation for (a residential visitor's host unit). */
  invited?: string[];
  /** §9.1 C5 (owner 2026-11-03): the washroom this person uses (a facility need, never a body attribute); else drawn (§5). */
  wc_use?: 'women' | 'men';
}

/** One §9 residential activity, visitor or courier in the resolved config (§2.3 `residential`; values from the library). */
export interface ResidentialActivity {
  per_unit_day: number; dwell_s: number; profile?: { weekday: number[]; weekend: number[] };
  [k: string]: unknown;
}
/** §2.3 run-config block `residential` (owner 2026-10-22, D1–D10, step 3): only for presets whose record includes residential. */
export interface ResidentialConfig {
  start_at_home: boolean;
  activities: Record<string, ResidentialActivity>;
  visitors: Record<string, ResidentialActivity>;
  couriers: Record<string, ResidentialActivity>;
}

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri';
/** Which desk an office-anchor occupant takes (owner 2026-10-20, spec §2.5 `desk_policy`, §8 desk assignment). */
export type DeskPolicy = 'assigned' | 'hot-desk';
export const DESK_POLICIES: readonly DeskPolicy[] = ['assigned', 'hot-desk'];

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
    intermediate: {
      per_day: Partial<Record<ProgrammeTag, number>>;
      /** Minimum time between two trips of one actor to the tag (§2.1 `intermediate.min_gap`). */
      min_gap_s: Partial<Record<ProgrammeTag, number>>;
      /** Café urge (§2.1 `intermediate.cafe_urge`, shape **A**): Gamma(gamma_shape) gaps since the last visit; first visit mean first_mean_s. */
      cafe_urge: { first_mean_s: number; gamma_shape: number };
    };
    /** §2.1 `lunch` (generated office occupants; p = 0 turns it off). Times are clock seconds. */
    lunch: {
      p: number; start_mean_s: number; start_sd_s: number; start_clip_s: [number, number];
      duration_mean_s: number; duration_sd_s: number; duration_clip_s: [number, number];
      location: { desk: number; 'cafe-kitchen': number; out: number };
    };
    office_day?: OfficeDayConfig;
    /** §2.1 `visitor.wait_s`: U(lo, hi) wait in the lobby until the host collects. */
    visitor: { wait_s: [number, number] };
    /** §2.1 `hybrid` (switch `scenario.hybrid`): office k_meas and day multipliers. */
    hybrid: { k_meas: { default: number; peak: number }; day: Record<Weekday, number> };
    /** §2.1 `meeting` (S16 shape). `per_person_day` (owner 2026-11-03, model fixes §9.1 C1): a stated-only override of the
     *  library record `meeting_visits_per_day`; absent from the resolved config unless the partial states it (§2). */
    meeting: { duration_s: number; size: [number, number]; random_window: [number, number]; fixed_s: number; per_person_day?: number };
    /** §2.1 `desk.hot_desk_score` (read only with `occupancy.desk_policy` "hot-desk"): weights of the window-side and
     *  away-from-circulation terms (each normalised to [0, 1] within the anchor room) and the scale of the Gumbel noise. */
    desk: { hot_desk_score: { w_window: number; w_quiet: number; noise_scale: number } };
    /** §2, §9.1 C5 (owner 2026-11-03): stated-only overrides of the library office Vals (absent unless the partial states them). */
    wc?: Partial<WcParams>;
    kitchen?: Partial<KitchenParams>;
  };
  profiles: Profile[];
  scenario: {
    day_type: 'weekday' | 'saturday' | 'sunday'; weekday: Weekday; window: { start_s: number; end_s: number }; occupancy_fraction: number;
    levels_in_run: string[]; arrival_share: Record<string, number>; population_surge: number; hybrid: boolean;
    /** §2.5, §9.1 C4 (owner 2026-11-03): office headcount H in people; stated-only (absent from the resolved config otherwise). */
    headcount?: number;
  };
  occupancy: {
    density_source: 'necb2020'; schedules: Record<string, { weekday: number[]; saturday: number[]; sunday: number[] }>;
    office_reshape: { peak_hours: [number, number]; mon: number; fri: number }; k_meas: { default: number; peak: number };
    k_user: Record<string, number>; ceiling_source: 'ashrae62.1';
    /** §2.5, §8 (owner 2026-10-20): "assigned" = each occupant's own desk for the day, drawn at random; "hot-desk" = each
     *  arrival takes the free desk with the best §2.1 `desk.hot_desk_score`. */
    desk_policy: DeskPolicy;
  };
  /** Scripted actors / planned events; empty `actors` ⇒ the Phase 3 generator fills both. `max_actors` = population × 1.1. */
  population: { actors: ScriptedActor[]; events: PlannedEvent[]; max_actors?: number };
  run: {
    seed: number; dt_s: number; duration_s?: number; record_every_steps: number; batch_frames: number;
    keyframe_every_s: number; snapshot_every_s: number; snapshot_offset_s: number; event_manager: 'v1' | 'v2';
    headless: boolean; density_cell_m: number; walk_cell_m: number; vga_cell_m: number;
  };
  /** §2.7 gaze pass (owner 2026-10-20, gaze): read only by metrics/gaze.ts; left out of config.hash (§2.6). */
  gaze: GazeConfig;
  /** §2.3 (step 3): present only when the preset record's entries include residential; absent for office (hash unchanged). */
  residential?: ResidentialConfig;
  /**
   * §11.8 W5 (owner 2026-11-03, whole-building Snowdon): the public population block, kept as stated (the §2.5 model-fix
   * pattern): present only when the partial config states `public` (`{}` gives every default), so no existing config.hash moves.
   */
  public?: PublicConfig;
}

/** §11.8 W5 run-config block `public` (values: the retail-food library Vals, §11.5). Schedules are NECB letters (WB11). */
export interface PublicConfig {
  cafe: { arrivals_per_m2_h: number; takeaway_share: number; takeaway_s: number; dine_in_s: number; staff: number; schedule: string };
  retail: { m2_per_person: number; k: number; dwell_s: number; m2_per_staff: number; schedule: string };
  /** §11.8 W6 (owner 2026-11-05): outdoor dining rooms whose source seats serve one café; present only when stated. */
  outdoor_dining?: OutdoorDiningConfig;
  /** §11.8 W7 (owner 2026-11-05): public open space (people stopping, café takeaway customers sitting); present only when stated. */
  open_space?: OpenSpaceConfig;
}

/** §11.8 W6 `public.outdoor_dining` (room ids refer to the plan). */
export interface OutdoorDiningConfig { links: { cafe: string; rooms: string[] }[]; outdoor_seat_share: number }
/** §11.8 W7 `public.open_space` (room ids refer to the plan). */
export interface OpenSpaceConfig {
  rooms: { room: string; cafe?: string }[];
  arrivals_per_m2_h: number; schedule: string; dwell_s: number; place_m2: number; takeaway_sit_share: number; takeaway_sit_s: number;
}

/** The §11.8 W6 / W7 defaults (retail-food library Vals, all A), without the required room lists. */
export function publicSpaceDefaults(lib: ProgrammeLibrary = LIBRARY): { outdoor_dining: Omit<OutdoorDiningConfig, 'links'>; open_space: Omit<OpenSpaceConfig, 'rooms'> } {
  const R = (id: string, k: string) => num(paramOf(lib, 'retail-food', id, k));
  const space = lib.entries.find((e) => e.id === 'retail-food')?.what_where.spaces.find((s) => s.name === 'public open space');
  return {
    outdoor_dining: { outdoor_seat_share: R('outdoor-seat-share', 'outdoor_seat_share') },
    open_space: {
      arrivals_per_m2_h: R('open-space-arrivals', 'arrivals_per_m2_h'), schedule: space?.schedule ?? 'C', dwell_s: R('open-space-dwell', 'dwell_s'),
      place_m2: R('open-space-place', 'place_m2'), takeaway_sit_share: R('takeaway-sit', 'takeaway_sit_share'), takeaway_sit_s: R('takeaway-sit', 'takeaway_sit_s'),
    },
  };
}

/** The §11.8 W5 defaults of the `public` block, read from the retail-food entry of the library (§11.5). */
export function publicDefaults(lib: ProgrammeLibrary = LIBRARY): PublicConfig {
  const R = (id: string, k: string) => num(paramOf(lib, 'retail-food', id, k));
  const cafeSpace = lib.entries.find((e) => e.id === 'retail-food')?.what_where.spaces.find((s) => s.tag === null && s.step2_tag === 'other');
  const shop = lib.entries.find((e) => e.id === 'retail-food')?.what_where.spaces.find((s) => s.tag === 'retail');
  const arrivals = activityOf(lib, 'retail-food', 'cafe-arrivals');
  return {
    cafe: {
      arrivals_per_m2_h: num(arrivals.per_m2_h), takeaway_share: R('cafe-takeaway', 'takeaway_share'),
      takeaway_s: R('cafe-takeaway', 'dwell_takeaway_s'), dine_in_s: R('cafe-takeaway', 'dwell_dine_in_s'),
      staff: R('cafe-staff', 'staff'), schedule: cafeSpace?.schedule ?? 'B',
    },
    retail: {
      m2_per_person: R('shop-occupancy', 'density_m2_per_person'), k: R('shop-occupancy', 'k'), dwell_s: R('shop-dwell', 'dwell_s'),
      m2_per_staff: R('shop-staff', 'm2_per_staff'), schedule: shop?.schedule ?? 'C',
    },
  };
}

type Deep<T> = { [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object ? Deep<T[K]> : T[K] };
export type PartialRunConfig = Omit<Deep<RunConfig>, 'public'> & { public?: Deep<PublicConfig> } & { run: { seed: number } & Deep<RunConfig['run']> };

/**
 * Defaults per spec §2.1–2.6 (sources cited there). Owner 2026-10-22, D1–D10, step 2: the programme values come from the
 * programme library (§11.5; `lib`, default the built-in `LIBRARY`); the physical parameters stay here. The object is
 * written in today's key order so every reader (and every `Object.entries` loop of the sim) sees today's order.
 */
export function defaultConfig(preset: Preset = 'office', lib: ProgrammeLibrary = LIBRARY): RunConfig {
  const P = (id: string, k: string) => num(paramOf(lib, 'office', id, k)), PP = (id: string, k: string) => pair(paramOf(lib, 'office', id, k));
  const E = (k: string) => paramOf(lib, 'office', 'elevator', k), ER = (k: string) => paramOf(lib, 'residential', 'elevator', k);
  const rate = (id: string) => num(activityOf(lib, 'office', id).per_day), gap = (id: string) => num(activityOf(lib, 'office', id).min_gap_s);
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
        office: { interval_s: num(E('interval_s')), wait_fraction: pair(E('wait_fraction')), up_peak_5min: num(E('up_peak_5min')), lunch_5min: pair(E('lunch_5min')) }, // library: office (S10 S11)
        residential: { interval_s: num(ER('interval_s')), awt_s: pair(ER('awt_s')), two_way_5min: pair(ER('two_way_5min')) }, // library: residential (S12)
        boarding: { board_s: 1.2, alight_s: 1.0, door_open_s: 2, door_close_s: 3, travel_s_per_level: 1.5 }, // S12; travel A
        wait_factor: 0.55, // D
      },
      vertical: { stair_share: { up: { '1': 0.5, '2': 0.2, '3+': 0.05 }, down: { '1': 0.6, '2': 0.3, '3+': 0.05 }, impaired_always_lift: true } }, // S10; A; 3+ owner 2026-10-24
      encounter: { r_m: 1.5, T_s: 20, facing_deg: 60, p_recruit: 0 }, // S41 S42 S38
      // Programme values from the library space records and the office activities (§11.5; values and sources there).
      dwell_per_visit: { wc: dwellOf(lib, 'wc'), meeting: dwellOf(lib, 'meeting'), 'cafe-kitchen': dwellOf(lib, 'cafe-kitchen'), 'print-aux': dwellOf(lib, 'print-aux'), reception: dwellOf(lib, 'reception'), 'parcel-room': dwellOf(lib, 'parcel-room'), amenity: dwellOf(lib, 'amenity'), lobby: dwellOf(lib, 'lobby') },
      intermediate: {
        per_day: { wc: rate('wc'), 'cafe-kitchen': rate('cafe-kitchen'), 'print-aux': rate('print-aux') },
        min_gap_s: { wc: gap('wc'), 'print-aux': gap('print-aux') },
        cafe_urge: { first_mean_s: P('cafe-kitchen', 'first_mean_s'), gamma_shape: P('cafe-kitchen', 'gamma_shape') },
      },
      lunch: {
        p: P('lunch', 'p'), start_mean_s: P('lunch', 'start_mean_s'), start_sd_s: P('lunch', 'start_sd_s'), start_clip_s: PP('lunch', 'start_clip_s'),
        duration_mean_s: P('lunch', 'duration_mean_s'), duration_sd_s: P('lunch', 'duration_sd_s'), duration_clip_s: PP('lunch', 'duration_clip_s'),
        location: { desk: P('lunch', 'location_desk'), 'cafe-kitchen': P('lunch', 'location_cafe_kitchen'), out: P('lunch', 'location_out') },
      },
      visitor: { wait_s: PP('visitor-wait', 'wait_s') },
      hybrid: { k_meas: { default: P('hybrid', 'k_meas_default'), peak: P('hybrid', 'k_meas_peak') }, day: { mon: P('hybrid', 'day_mon'), tue: P('hybrid', 'day_tue'), wed: P('hybrid', 'day_wed'), thu: P('hybrid', 'day_thu'), fri: P('hybrid', 'day_fri') } },
      meeting: { duration_s: P('meetings', 'duration_s'), size: PP('meetings', 'size'), random_window: PP('meetings', 'random_window'), fixed_s: P('meetings', 'fixed_s') },
      desk: { hot_desk_score: { w_window: P('desk', 'w_window'), w_quiet: P('desk', 'w_quiet'), noise_scale: P('desk', 'noise_scale') } },
    },
    profiles: presetProfiles(lib, preset),
    scenario: { day_type: 'weekday', weekday: 'wed', window: { start_s: 25200, end_s: 68400 }, occupancy_fraction: 1, levels_in_run: [], arrival_share: {}, population_surge: 1, hybrid: false },
    occupancy: {
      density_source: 'necb2020', schedules: {}, office_reshape: { peak_hours: PP('office_reshape', 'peak_hours'), mon: P('office_reshape', 'mon'), fri: P('office_reshape', 'fri') },
      k_meas: { default: P('k_meas', 'default'), peak: P('k_meas', 'peak') }, k_user: {}, ceiling_source: 'ashrae62.1', desk_policy: activityOf(lib, 'office', 'desk').setting as DeskPolicy, // owner 2026-10-20
    },
    population: { actors: [], events: [] },
    run: {
      seed: 0, dt_s: DT_DEFAULT_S, record_every_steps: 5, batch_frames: 20, keyframe_every_s: 60, snapshot_every_s: 3600,
      snapshot_offset_s: 450, event_manager: 'v1', headless: false, density_cell_m: 1.0, walk_cell_m: 0.5, vga_cell_m: 1.0,
    },
    gaze: defaultGaze(), // §2.7
    // §2.3 (owner 2026-10-22, D1–D10, step 3): the residential block only where the preset record includes residential.
    ...(lib.presets[preset].entries.includes('residential') ? { residential: residentialBlock(lib) } : {}),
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
export function resolveConfig(partial: PartialRunConfig, lib: ProgrammeLibrary = LIBRARY): RunConfig {
  // §2.3 reserved (owner 2026-10-24): designer-chosen behaviour scenarios are not built; stating them is rejected.
  if (isObj((partial as any).residential) && (partial as any).residential.scenarios !== undefined)
    throw new RangeError('E_CONFIG_RESERVED: residential.scenarios is reserved (behaviour scenarios, not built yet)');
  const base = defaultConfig(partial.preset ?? 'office', lib);
  // A preset without the residential block (office) ignores a stated one, so its config.hash is unchanged (§2.3, A).
  const over = base.residential === undefined && (partial as any).residential !== undefined ? (({ residential: _r, ...rest }) => rest)(partial as any) : partial;
  const c = merge(base, over);
  // §11.8 W5: the `public` block only when stated; `{}` gives every default, a stated leaf replaces its default.
  if (partial.public !== undefined) {
    const { outdoor_dining, open_space, ...rest } = partial.public as Deep<PublicConfig> & Record<string, unknown>;
    c.public = merge(publicDefaults(lib), rest) as PublicConfig;
    // §11.8 W6 / W7: each key only when the partial states it (the W5 rule one level down; `public: {}` is unchanged).
    const d = publicSpaceDefaults(lib);
    if (outdoor_dining !== undefined) c.public.outdoor_dining = merge(d.outdoor_dining, outdoor_dining) as OutdoorDiningConfig;
    if (open_space !== undefined) c.public.open_space = merge(d.open_space, open_space) as OpenSpaceConfig;
  }
  if (partial.profiles) c.profiles = partial.profiles as Profile[]; // arrays replace, never merge by index
  // An explicitly empty `intermediate.per_day` silences every trip incl. the café urge (spec §9 "per_day is emptied"); a
  // non-empty one still merges over the defaults (A).
  const per = partial.parameters?.intermediate?.per_day;
  if (per && isObj(per) && !Object.keys(per).length) c.parameters.intermediate.per_day = {};
  if (!Number.isInteger(c.run.seed) || c.run.seed < 0 || c.run.seed > 0xffffffff) throw new RangeError('run.seed must be a uint32');
  if (c.parameters.office_day !== undefined) {
    const d = c.parameters.office_day;
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new RangeError('parameters.office_day must be an object');
    for (const name of ['work_s', 'lunch_s', 'arrival_window_s', 'rush_window_s'] as const) {
      const p = d[name];
      if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) || p[0] > p[1]
        || ((name === 'work_s' || name === 'lunch_s') && p[0] <= 0)) throw new RangeError(`parameters.office_day.${name} must be a finite ordered pair`);
    }
    const [a0, a1] = d.arrival_window_s, [r0, r1] = d.rush_window_s;
    if (!(0 <= a0 && a0 < r0 && r0 < r1 && r1 < a1 && a1 <= 86400)) throw new RangeError('parameters.office_day.arrival_window_s must strictly contain rush_window_s within one day');
    if (!Number.isFinite(d.rush_share) || d.rush_share < 0 || d.rush_share > 1) throw new RangeError('parameters.office_day.rush_share must be between 0 and 1');
  }
  if (!DESK_POLICIES.includes(c.occupancy.desk_policy)) throw new RangeError(`occupancy.desk_policy must be one of ${DESK_POLICIES.join(', ')}`);
  if (!(c.run.dt_s > 0)) throw new RangeError('run.dt_s must be > 0');
  if (c.scenario.headcount !== undefined && !(Number.isInteger(c.scenario.headcount) && c.scenario.headcount >= 0)) throw new RangeError('scenario.headcount must be an integer ≥ 0');
  if (c.run.walk_cell_m < 0.25 || c.run.walk_cell_m > 0.5) throw new RangeError(`run.walk_cell_m ${c.run.walk_cell_m} outside [0.25, 0.5]`);
  if (!Number.isInteger(c.run.record_every_steps) || c.run.record_every_steps < 1) throw new RangeError('run.record_every_steps must be an integer ≥ 1');
  checkGaze(c.gaze, c.run.dt_s, c.run.record_every_steps);
  c.run.duration_s ??= c.scenario.window.end_s - c.scenario.window.start_s;
  return c;
}

/**
 * Model-fix values (owner 2026-11-03, spec §2 "New run-config fields", §9.1): each is a stated-only override; unstated, the
 * sim reads the built-in library's value (§2.6 rule 2), which `build_hash` covers, so no existing config.hash moves.
 */
export interface WcParams { women_share: number; women_factor: number; urinal_share: number; urinal_s: number }
export interface KitchenParams { drink_s: number; heat_share: number; heat_s: number }
/** `parameters.wc` (§2): each key stated, else the library office record `wc` (params). */
export function wcParams(c: RunConfig): WcParams {
  const st = c.parameters.wc ?? {}, L = (k: string) => num(paramOf(LIBRARY, 'office', 'wc', k));
  return { women_share: st.women_share ?? L('women_share'), women_factor: st.women_factor ?? L('women_factor'), urinal_share: st.urinal_share ?? L('urinal_share'), urinal_s: st.urinal_s ?? L('urinal_s') };
}
/** `parameters.kitchen` (§2): each key stated, else the library office record `kitchen`. */
export function kitchenParams(c: RunConfig): KitchenParams {
  const st = c.parameters.kitchen ?? {}, L = (k: string) => num(paramOf(LIBRARY, 'office', 'kitchen', k));
  return { drink_s: st.drink_s ?? L('drink_s'), heat_share: st.heat_share ?? L('heat_share'), heat_s: st.heat_s ?? L('heat_s') };
}

export function meetingRate(c: RunConfig): number {
  return c.parameters.meeting.per_person_day ?? num(activityOf(LIBRARY, 'office', 'meeting_visits_per_day').per_day);
}

/**
 * SHA-256 of the canonical JSON (sorted keys, no whitespace) of the resolved config with `run.seed` left out — spec §2.6
 * (owner 2026-10-18, question (j) option 1): runs of one config over N seeds share a hash; the run record keeps the seed
 * in its own field (§4). The `gaze` block is also left out (§2.6, owner 2026-10-20, gaze).
 */
export function configHash(c: RunConfig): string {
  const { seed: _seed, ...run } = c.run;
  const { gaze: _gaze, ...rest } = c; // §2.6 (owner 2026-10-20, gaze): the gaze block has its own gaze_hash
  return hashOf({ ...rest, run });
}
