// Programme library types (spec §11.5; owner 2026-10-22, D1–D10, step 2). Pure types: no I/O, no clock, no randomness.
//
// Every number in the library is a `Val` (gate `library.provenance_on_every_value`). Every record carries `read_by`
// (who reads it today; [] = skeleton, read by nothing). Only a record with `legacy: true` may be read by `sim`, `config`
// or `loader` in step 2 (`L_READ_BY`), so no new or [s] value can reach a run.
import type { AccessClass, AccessGroup, ProgrammeTag, TargetType } from '../plan/schema';

export type Prov = 'sourced' | 'derived' | 'assumption';
/** One value with its provenance (§11.5 "Value and provenance"). */
export interface Val {
  v: number | [number, number] | number[];
  unit: string;
  prov: Prov;
  /** sourced: a brief id with page / table, or an RM-n id read on the page; derived: the derivation; assumption: optional. */
  ref?: string;
  /** "v" = read on the page, "s" = read only in a search summary (never `sourced`). */
  read?: 'v' | 's';
  note?: string;
}

export type Reader = 'sim' | 'config' | 'loader' | 'diagnosis' | 'ui' | 'robustness';
/** A record: who reads it today, and whether it holds a value that exists today (§11.5 `legacy`). */
export interface Rec { read_by: Reader[]; legacy?: true }

export type EntryId = 'office' | 'residential' | 'retail-food' | 'shared' | 'service';
export const ENTRY_IDS: readonly EntryId[] = ['office', 'residential', 'retail-food', 'shared', 'service'];

/** §2.2 Profile with every number a Val. */
export interface ProfileVals {
  role: 'occupant' | 'visitor' | 'staff'; share: Val; mobility: { impaired_share: Val }; speed_class: string;
  presence: { own: Val; other: Val; aux: Val; out: Val }; access: AccessClass; host_required: boolean;
}
export interface PopulationRecord extends Rec {
  id: string;
  role: 'occupant' | 'visitor' | 'staff' | 'resident' | 'customer' | 'courier';
  from: 'anchor' | 'street' | 'lane' | 'reception';
  anchor_tags: ProgrammeTag[];
  /** Today's profile (legacy records); absent on skeleton populations. */
  profile?: ProfileVals;
  note?: string;
}

export interface Synonym { pattern: string; legacy_index?: number }
export interface SpaceRecord extends Rec {
  /** The §1.4 tag this record owns; null = a skeleton space (a tag from step 3–4 on). */
  tag: ProgrammeTag | null;
  /** The tag a label of this space resolves to in step 2 (required when `tag` is null). */
  step2_tag?: ProgrammeTag;
  name: string;
  synonyms: Synonym[];
  role: 'anchor' | 'transient' | 'circulation';
  access: AccessClass;
  circulation: boolean;
  bookable: boolean;
  target_type: TargetType | null;
  /** NECB 2020 Table A-8.4.3.3 (T9); A where the table has no row. */
  density_m2_per_person: Val;
  /** ASHRAE 62.1 Table 6-1 (T5) / A: the transient-room ceiling (§8). */
  ceiling_m2_per_person?: Val;
  schedule: 'A' | 'B' | 'C' | 'G' | 'H';
  dwell_per_visit?: Val;
  /** Exposure sensitivity (step 3: read by the suggest-layouts ranking and the `exposed` problem type, §11.4 S3, §11.5.1). */
  exposure: 'sensitive' | 'wanted' | 'neutral';
  /** Step 3 (§1.2 places): area per auto place of a destination space without targets (A). */
  place_m2?: Val;
  /** Step 3 (§11.2 add-opening): an enclosed programme takes a door, else an opening. */
  enclosed?: boolean;
  /** Step 3 (§1.4): the default groups of a tag that the ladder cannot express (the four new residential tags). */
  groups?: AccessGroup[];
  /** Trip purpose code of a walk to this tag (`metrics/purpose.ts` `purposeOfTag`; A, today's map). */
  purpose?: string;
  note?: string;
}

export interface ActivityRecord extends Rec {
  id: string;
  to: ProgrammeTag | string;
  per_day?: Val;
  per_unit_day?: Val;
  per_m2_h?: Val;
  timing: 'constant-rate' | 'urge' | 'window' | 'meeting' | 'lunch' | 'visit';
  min_gap_s?: Val;
  params?: Record<string, Val>;
  /** A non-numeric setting of the record (e.g. the default desk policy). */
  setting?: string;
  /** The §2.1 label of the value. */
  label?: string;
  /** Step 3 (§9 table): a residential trip of a resident, a visitor or a courier (the `residential` config group). */
  kind?: 'activity' | 'visitor' | 'courier';
  /** Step 3 (§9 rule column): the chaining rule of a residential activity. */
  chain?: 'next-return' | 'departure-or-return';
  note?: string;
}

export interface Question { id: string; text: string; ask?: string; lever?: string }
export interface BenchmarkRecord extends Rec { key: string; value: Val; applies_to: string; note?: string }
/** A design move. `text` / `effect` are templates: `{name}` is filled by the card (diagnosis/derive.ts). */
export interface MoveRecord extends Rec {
  id: string;
  problem_kind: string;
  text: string;
  effect?: string;
  /** The §11.2 plan-edit template it preloads, or "new-plan" / "manual" / "none". */
  template?: string;
  params?: Record<string, Val>;
  /** add-room: the tag, id key and label of the added room (`ADD_ROOM`). */
  add_room?: { tag: ProgrammeTag; key: string; label: string };
}
export interface Judge {
  nouns: { anchor: string; anchors: string; place: string; places: string; day: string };
  questions: Question[];
  benchmarks: BenchmarkRecord[];
  moves: MoveRecord[];
  egress_origins: TargetType[] | 'all';
  purpose_label: Record<string, string>;
  /** VariantRecord ids of the assumptions this programme is checked against. */
  assumed: string[];
  /** Step 3 (§11.5.1): the generic problem types whose cards this programme may raise. */
  problems?: ProblemType[];
}
/** The §11.5.1 generic problem types. */
export const PROBLEM_TYPES = ['overfull', 'far', 'through-dwell', 'exposed', 'pinch', 'egress', 'vertical-wait', 'encounter'] as const;
export type ProblemType = (typeof PROBLEM_TYPES)[number];
/** Step 3 (§1.4, §11.5): admission groups beyond the ladder. */
export interface WhoMayEnter { extra_groups: Partial<Record<ProgrammeTag, AccessGroup[]>>; population_groups: Record<string, AccessGroup[]> }

export interface ProgrammeEntry {
  id: EntryId;
  name: string;
  status: 'active' | 'skeleton';
  who: { populations: PopulationRecord[] };
  what_where: { spaces: SpaceRecord[] };
  when: { activities: ActivityRecord[] };
  /** Access groups (step 3, D3; §1.4): extra room groups per tag and extra actor groups per population. */
  who_may_enter: WhoMayEnter;
  judge: Judge;
  // `decision_points` (Layer 1 / Layer 2, decisions.md row "Owner direction 2026-10-22: rate-anchored AI choices") is
  // reserved and ABSENT in step 2 (`L_RESERVED` if present).
  /** Furniture kits of the layout generator (suggest layouts, stage S2; §11.4.2), in enumeration order. */
  kits?: KitRecord[];
}

/** One furniture kit (§11.4.2): `options` = place pitch along a row; `parts` = band depths across a row from the anchor
 *  side (absent: a counter-only kit); `dims` = the kit's other sizes. */
export interface KitRecord extends Rec {
  kit: 'bench-double' | 'bench-single' | 'desk-room' | 'table' | 'counter-tables' | 'sofa-group' | 'reception-counter'
    | 'parcel-shelves' | 'laundry-bank' | 'bins' | 'bike-racks' | 'gym-floor';
  tag: ProgrammeTag;
  label: string;
  options: Val;
  parts?: Val;
  dims: Record<string, Val>;
  /** Step 3 (A): the kit is not offered to a room whose label matches this pattern (the lounge sense of an amenity room). */
  unless_label?: string;
  note?: string;
}

export interface PresetRecord extends Rec {
  entries: EntryId[];
  profiles_from: EntryId | 'office+unit-invited';
  elevator: 'office' | 'residential';
  entrance_share?: Record<string, Val>;
}
export interface ThresholdRecord extends Rec { value: Val; unit: string; meaning: string; source: string }
export interface VariantRecord extends Rec { id: string; assumption: string; label: string; applies_to: EntryId | 'all' }
export interface SourceRef { id: string; cite: string; read?: 'v' | 's' }

export interface ProgrammeLibrary {
  library_version: '1.0';
  sources: SourceRef[];
  entries: ProgrammeEntry[];
  presets: { office: PresetRecord; residential: PresetRecord; 'mixed-use': PresetRecord };
  generic: { thresholds: Record<string, ThresholdRecord>; robustness: VariantRecord[] };
}

export interface LibraryError { code: 'L_SCHEMA' | 'L_DUP_ID' | 'L_TAG_OWNER' | 'L_SYNONYM_REGEX' | 'L_RESERVED' | 'L_READ_BY' | 'L_PROVENANCE'; path: string; message: string }

/** A meaning of a label: the entry whose pattern matches it, the tag it owns (null = skeleton) and its step-2 tag. */
export interface Sense { entry: EntryId; tag: ProgrammeTag | null; step2_tag: ProgrammeTag }
export type LabelRule = 'plan' | 'single' | 'context' | 'majority' | 'legacy';
export interface LabelResolution { tag: ProgrammeTag; rule: LabelRule; senses: Sense[] }
export interface SynonymAmbiguous { code: 'W_SYNONYM_AMBIGUOUS'; room: string; level: string; label: string; senses: Sense[]; chosen: ProgrammeTag; rule: LabelRule }
