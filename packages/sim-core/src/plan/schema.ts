// Contract 1 — plan.json (spec §1). Types are the loaded (defaults-filled) form.
import type { Pt, Seg } from '../geom';
export type { Pt, Seg };

export const PROGRAMME_TAGS = [
  'lobby', 'reception', 'open-plan', 'cellular', 'meeting', 'cafe-kitchen', 'print-aux', 'wc',
  'corridor', 'stair', 'elevator-lobby', 'parcel-room', 'amenity', 'unit', 'retail',
  'parkade-lobby', 'loading', 'other',
] as const;
export type ProgrammeTag = (typeof PROGRAMME_TAGS)[number];

/** Ordered by rank: an actor may enter iff room.access ≤ actor.access (spec §1.4). */
export const ACCESS_CLASSES = ['public', 'occupant', 'invited', 'staff'] as const;
export type AccessClass = (typeof ACCESS_CLASSES)[number];

export const ZONE_TAGS = ['desk', 'seat', 'queue-line', 'service-point', 'door', 'waiting-area'] as const;
export type ZoneTag = (typeof ZONE_TAGS)[number];

export type TargetType = 'desk' | 'seat' | 'counter' | 'equipment' | 'bed';
export type LevelKind = 'ground' | 'typical' | 'parkade' | 'roof';
export type EntranceKind = 'street' | 'parkade-elevator' | 'loading' | 'elevator' | 'stair';

interface TagDefault {
  access: AccessClass;
  circ: boolean;
  bookable: boolean;
  role: 'anchor' | 'transient';
  target?: TargetType;
  /** NECB 2020 Table A-8.4.3.3 m²/person (brief §2b, T9); A where the table has no row. */
  density: number;
}

// Spec §1.4 tag-defaults table; densities brief §2b.
export const TAG_DEFAULTS: Record<ProgrammeTag, TagDefault> = {
  lobby: { access: 'public', circ: true, bookable: false, role: 'transient', density: 10 },
  'elevator-lobby': { access: 'public', circ: true, bookable: false, role: 'transient', density: 10 },
  corridor: { access: 'public', circ: true, bookable: false, role: 'transient', density: 100 },
  stair: { access: 'public', circ: true, bookable: false, role: 'transient', density: 100 }, // A
  'parkade-lobby': { access: 'public', circ: true, bookable: false, role: 'transient', density: 10 },
  reception: { access: 'public', circ: false, bookable: false, role: 'transient', target: 'counter', density: 10 }, // A: lobby value
  retail: { access: 'public', circ: false, bookable: false, role: 'transient', target: 'counter', density: 30 },
  'open-plan': { access: 'occupant', circ: false, bookable: false, role: 'anchor', target: 'desk', density: 20 },
  cellular: { access: 'occupant', circ: false, bookable: false, role: 'anchor', target: 'desk', density: 20 },
  meeting: { access: 'occupant', circ: false, bookable: true, role: 'transient', target: 'seat', density: 5 },
  'cafe-kitchen': { access: 'occupant', circ: false, bookable: false, role: 'transient', target: 'seat', density: 10 },
  amenity: { access: 'occupant', circ: false, bookable: false, role: 'transient', target: 'seat', density: 10 },
  'print-aux': { access: 'occupant', circ: false, bookable: false, role: 'transient', target: 'equipment', density: 100 },
  wc: { access: 'occupant', circ: false, bookable: false, role: 'transient', target: 'equipment', density: 30 },
  unit: { access: 'invited', circ: false, bookable: false, role: 'anchor', target: 'seat', density: 25 }, // capacity by CoV rule, not density
  'parcel-room': { access: 'occupant', circ: false, bookable: false, role: 'transient', target: 'equipment', density: 100 },
  loading: { access: 'staff', circ: false, bookable: false, role: 'transient', target: 'equipment', density: 100 },
  other: { access: 'occupant', circ: false, bookable: false, role: 'transient', density: 100 }, // A
};

/** Tags whose rooms get auto-generated targets when they have none (spec §1.2). */
export const AUTO_TARGET_TAGS: ProgrammeTag[] = ['open-plan', 'cellular', 'meeting', 'cafe-kitchen', 'amenity', 'retail', 'unit'];

export interface Level {
  id: string; name?: string; elevation_m: number; floor_to_floor_m?: number; kind: LevelKind;
  /** The level has a street at its floor (owner 2026-10-22, D1–D10, step 1, D4). Kept only when stated (§1.3 rule 13); read through `isGrade` (plan/thresholds.ts). */
  grade?: boolean;
}

export interface Room {
  id: string; level: string; polygon: Pt[]; label?: string; tag: ProgrammeTag;
  area_m2: number; capacity: number; access: AccessClass; is_circulation: boolean; bookable: boolean;
  unit?: { bedrooms: number }; density_m2_per_person?: number; ceiling_m2_per_person?: number;
}

export interface Zone { id: string; level: string; polygon: Pt[]; room: string; tag: ZoneTag; capacity?: number }

export interface Target {
  id: string; level: string; point: Pt; room: string; type: TargetType;
  assignment: 'assigned' | 'shared'; heading_deg: number; auto_generated?: boolean;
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
  id: string; level: string; type: 'stair' | 'elevator'; stops: Stop[];
  stair?: { rise_m: number; length_m: number; width_m: number };
  elevator?: ElevatorSpec; exit: boolean;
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
