// Contract 1 — plan.json (spec §1). Types are the loaded (defaults-filled) form.
import type { Pt, Seg } from '../geom';
import { tagDefaults, type TagDefault } from '../programmes/views';
import { LIBRARY } from '../programmes/library';
export type { Pt, Seg };

export const PROGRAMME_TAGS = [
  'lobby', 'reception', 'open-plan', 'cellular', 'meeting', 'cafe-kitchen', 'print-aux', 'wc',
  'corridor', 'stair', 'elevator-lobby', 'parcel-room', 'amenity', 'unit', 'retail',
  'parkade-lobby', 'loading', 'other',
  // Step 3 (owner 2026-10-22, D1–D10, step 3, D8): residential shared rooms, appended so every earlier index (keyframe codes) holds.
  'laundry', 'garbage-room', 'bike-room', 'storage',
] as const;
export type ProgrammeTag = (typeof PROGRAMME_TAGS)[number];

/** Ordered by rank: an actor may enter iff room.access ≤ actor.access (spec §1.4). */
export const ACCESS_CLASSES = ['public', 'occupant', 'invited', 'staff'] as const;
export type AccessClass = (typeof ACCESS_CLASSES)[number];
/** Access groups (spec §1.4, owner 2026-10-22, D1–D10, step 3, D3): the four classes plus the residential groups. */
export const ACCESS_GROUPS = ['public', 'occupant', 'invited', 'staff', 'resident', 'visitor', 'courier'] as const;
export type AccessGroup = (typeof ACCESS_GROUPS)[number];
/**
 * A room's `access` (§1.2, §1.3 rule 15): a class, or a stated group array kept as stated. The array is typed with a
 * string brand so readers written for the class (string) form still compile; at run time it is an array — narrow with
 * `Array.isArray` and decide admission with `admits` (plan/access.ts).
 */
export type StatedGroups = AccessGroup[] & string;
export type RoomAccess = AccessClass | StatedGroups;

export const ZONE_TAGS = ['desk', 'seat', 'queue-line', 'service-point', 'door', 'waiting-area'] as const;
export type ZoneTag = (typeof ZONE_TAGS)[number];

export type TargetType = 'desk' | 'seat' | 'counter' | 'equipment' | 'bed';
export type LevelKind = 'ground' | 'typical' | 'parkade' | 'roof';
export type EntranceKind = 'street' | 'parkade-elevator' | 'loading' | 'elevator' | 'stair';

// Spec §1.4 tag-defaults table (owner 2026-10-22, D1–D10, step 2): a view of the programme library's space records
// (§11.5); the values are today's (densities brief §2b). The loader reads the library it is given (§2.6 rule 1).
export type { TagDefault } from '../programmes/views';
export const TAG_DEFAULTS: Record<ProgrammeTag, TagDefault> = tagDefaults(LIBRARY);

/** Tags whose rooms get auto-generated targets when they have none (spec §1.2). */
export const AUTO_TARGET_TAGS: ProgrammeTag[] = ['open-plan', 'cellular', 'meeting', 'cafe-kitchen', 'amenity', 'retail', 'unit'];

export interface Level {
  id: string; name?: string; elevation_m: number; floor_to_floor_m?: number; kind: LevelKind;
  /** The level has a street at its floor (owner 2026-10-22, D1–D10, step 1, D4). Kept only when stated (§1.3 rule 13); read through `isGrade` (plan/thresholds.ts). */
  grade?: boolean;
}

export interface Room {
  id: string; level: string; polygon: Pt[]; label?: string; tag: ProgrammeTag;
  /** A class (the ladder; stated or the tag default), or a stated group array kept as stated (§1.3 rule 15). Read through `admits` (plan/access.ts). */
  area_m2: number; capacity: number; access: RoomAccess; is_circulation: boolean; bookable: boolean;
  unit?: { bedrooms: number }; density_m2_per_person?: number; ceiling_m2_per_person?: number;
  /** §1.2 (owner 2026-11-03, model fixes C5): only on a `wc` room; kept only when stated; read through `wcUse` (plan/fixtures.ts). */
  wc_use?: WcUse;
}

/** Who uses a WC room (§1.2 "Washroom use and fixtures"). */
export type WcUse = 'women' | 'men' | 'all';
export const WC_USES: readonly WcUse[] = ['women', 'men', 'all'];
/** A drawn fixture (§1.2): on an `equipment` target; wc / urinal / lavatory in a `wc` room, drink / microwave in a café. */
export type FixtureKind = 'wc' | 'urinal' | 'lavatory' | 'drink' | 'microwave';
export const FIXTURE_KINDS: readonly FixtureKind[] = ['wc', 'urinal', 'lavatory', 'drink', 'microwave'];

/** `programme` (step 3, D2) makes the zone a destination space (§1.2, §9); kept only when stated (§1.3 rule 15); defaults in `resolveZone`. */
export interface Zone { id: string; level: string; polygon: Pt[]; room: string; tag: ZoneTag; capacity?: number; programme?: ProgrammeTag }

export interface Target {
  id: string; level: string; point: Pt; room: string; type: TargetType;
  assignment: 'assigned' | 'shared'; heading_deg: number; auto_generated?: boolean;
  /** §1.2 (owner 2026-11-03, model fixes C5): a drawn fixture; kept only when stated. One fixture serves one person at a time. */
  fixture?: FixtureKind;
}

export const SEE_THROUGH = ['solid', 'glazed', 'frosted', 'perforated'] as const;
export type SeeThrough = (typeof SEE_THROUGH)[number];
export const ELEMENT_WALK = ['blocks', 'passable'] as const;
export type ElementWalk = (typeof ELEMENT_WALK)[number];
export const ELEMENT_USE = ['none', 'seat', 'counter', 'gathering'] as const;
export type ElementUse = (typeof ELEMENT_USE)[number];

/**
 * An `obstacles[]` entry — an **element** (spec §1.2; owner 2026-10-20, elements): furniture, column, wall, half wall,
 * glazed / frosted partition, screen, couch, island, planter, gathering furniture … Kept by the loader exactly as stated
 * (rule 10): every optional field stays absent when the file omits it; readers resolve defaults with `resolveElement`
 * (`plan/elements.ts`). Exactly one of `polygon` (a footprint) or `segment` (a thin vertical plane). An entry with only
 * `polygon` (+ `height_m`) is a legacy obstacle and means what it meant before.
 */
export interface Obstacle {
  id: string; level: string;
  polygon?: Pt[]; segment?: Seg;
  /** Drawing only (segments; default 0.1); the model treats a segment as zero-thickness. */
  thickness_m?: number;
  /** Top above the level's floor (> 0; default `gaze.furniture_top_m`). Read only by the gaze pass. */
  height_m?: number;
  /** Underside of a raised element (≥ 0, < height_m; default 0). */
  bottom_m?: number;
  see_through?: SeeThrough;
  /** Frosted band [z0, z1], absolute heights (req iff frosted). */
  band_m?: [number, number];
  /** Perforated sight transmission t ∈ [0, 1] (req iff perforated). */
  transmission?: number;
  walk?: ElementWalk;
  /** Tier 3: stored, hashed and shown only until the Layer 1 spec (§15.7). */
  use?: ElementUse;
  capacity?: number;
  /** Free text shown in the UI; never read by model code. */
  name?: string; category?: string;
}

export const THRESHOLD_KINDS = ['door', 'opening', 'glazed', 'half', 'steps', 'ramp'] as const;
export type ThresholdKind = (typeof THRESHOLD_KINDS)[number];

/**
 * A `doors[]` entry — a **threshold** (spec §1.2; owner 2026-10-22, D1–D10, step 1): one piece of room boundary with a kind.
 * The loader writes `rooms` and the four legacy door defaults into every entry (as before thresholds) and `kind` plus the
 * kind-only fields only when the file states them (§1.3 rule 13); readers resolve them with `resolveThreshold`.
 */
export interface Door {
  id: string; level: string; segment: Seg; rooms: [string, string]; width_m: number;
  swing: 'none' | 'into-a' | 'into-b' | 'both'; leaf_into_path: boolean; access_controlled: boolean;
  /** Absent = a door. */
  kind?: ThresholdKind;
  /** glazed: sight as a segment element (§1.2). */
  see_through?: SeeThrough; band_m?: [number, number]; transmission?: number;
  /** half: top of the half wall [m] (default 1.1, A). */
  height_m?: number;
  /** steps / ramp: rise [m] (req), traversal length [m] (default 1.6 × / 12 × rise), ramp speed factor (default 0.9). */
  rise_m?: number; length_m?: number; speed_factor?: number;
}

/** A drawn counting line (§1.2 `count_lines[]`, §11 "Counting lines"); never read by the model. */
export interface CountLine { id: string; level: string; segment: Seg; name?: string }

export interface Entrance {
  id: string; level: string; door?: string; vertical_link?: string; kind: EntranceKind;
  arrival_share: number; auto_generated?: boolean;
  /** The entrance's outside threshold is an exit for egress (§1.2; kept only when stated; read through `isExit`). */
  exit?: boolean;
}

export interface ServicePoint {
  id: string; level: string; target: string; servers: number;
  service_time: { dist: 'const' | 'exp' | 'lognormal'; mean_s: number; sd_s?: number };
  queue_zone?: string; queue_capacity?: number;
}

export interface Stop { level: string; point: Pt; zone?: string; room: string }

/** Timings the plan omits come from the run config (`parameters.elevator`: preset interval, `boarding`) — spatial/vertical.ts. */
export interface ElevatorSpec {
  car_capacity: number; interval_s?: number; door_open_s?: number; door_close_s?: number;
  board_s?: number; alight_s?: number; travel_s_per_level?: number;
}

export interface VerticalLink {
  id: string; level: string; type: 'stair' | 'elevator' | 'ramp'; stops: Stop[];
  stair?: { rise_m: number; length_m: number; width_m: number };
  elevator?: ElevatorSpec; exit: boolean;
  ramp?: { rise_m: number; length_m: number; width_m: number; speed_factor: number; path: [number, number, number][] };
}

export interface Plan {
  schema_version: '1.0'; id: string; name?: string;
  source?: { kind: 'rhino' | 'massing-tool' | 'fixture' | 'dxf'; file?: string; exported_at?: string };
  units: 'm'; frame: 'rhino-world-xy-zup'; epsilon_m: number;
  synonyms: Record<string, ProgrammeTag>;
  levels: Level[]; rooms: Room[]; zones: Zone[]; targets: Target[]; obstacles: Obstacle[];
  doors: Door[]; entrances: Entrance[]; service_points: ServicePoint[]; vertical_links: VerticalLink[];
  /** Present only when the file states it (§1.2; an empty array is never written in). */
  count_lines?: CountLine[];
  warnings: string[];
}

export interface LoaderError { code: string; message: string }
