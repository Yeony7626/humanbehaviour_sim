// Views of the programme library in today's shapes (spec §11.5; owner 2026-10-22, D1–D10, step 2): the §1.4 tag
// defaults, ceilings, schedule letters, profiles, purpose map and programme parameters, read by the loader,
// `resolveConfig`, the occupancy model and the purpose map. Values are the library's; for the built-in library they equal
// today's tables exactly. Pure. Imports only types from plan/schema (no runtime cycle).
import type { AccessClass, ProgrammeTag, TargetType } from '../plan/schema';
import type { ActivityRecord, EntryId, ProfileVals, ProgrammeEntry, ProgrammeLibrary, SpaceRecord, Val } from './types';

export interface TagDefault {
  access: AccessClass; circ: boolean; bookable: boolean; role: 'anchor' | 'transient'; target?: TargetType;
  /** NECB 2020 Table A-8.4.3.3 m²/person (brief §2b, T9); A where the table has no row. */
  density: number;
}

/** The number of a scalar Val. */
export const num = (x: Val | undefined): number => { const v = x?.v; if (typeof v !== 'number') throw new RangeError('programme library: expected a scalar Val'); return v; };
/** The pair of a [lo, hi] Val. */
export const pair = (x: Val | undefined): [number, number] => { const v = x?.v; if (!Array.isArray(v) || v.length !== 2) throw new RangeError('programme library: expected a [lo, hi] Val'); return [v[0], v[1]]; };

export const entryOf = (lib: ProgrammeLibrary, id: EntryId): ProgrammeEntry => {
  const e = lib.entries.find((x) => x.id === id);
  if (!e) throw new RangeError(`programme library: no entry ${id}`);
  return e;
};
export const activityOf = (lib: ProgrammeLibrary, entry: EntryId, id: string): ActivityRecord => {
  const a = entryOf(lib, entry).when.activities.find((x) => x.id === id);
  if (!a) throw new RangeError(`programme library: no activity ${entry}/${id}`);
  return a;
};
/** A param Val of an activity. */
export const paramOf = (lib: ProgrammeLibrary, entry: EntryId, id: string, k: string): Val => {
  const v = activityOf(lib, entry, id).params?.[k];
  if (!v) throw new RangeError(`programme library: no param ${entry}/${id}.${k}`);
  return v;
};

/** The active space record of each tag (one owner per tag, `library.schema_valid`). */
export function spaceRecords(lib: ProgrammeLibrary): Map<ProgrammeTag, SpaceRecord> {
  const out = new Map<ProgrammeTag, SpaceRecord>();
  for (const e of lib.entries) for (const s of e.what_where.spaces) if (s.tag !== null && !out.has(s.tag)) out.set(s.tag, s);
  return out;
}

/** §1.4 tag defaults from the space records (= today's `TAG_DEFAULTS` for the built-in library). */
export function tagDefaults(lib: ProgrammeLibrary): Record<ProgrammeTag, TagDefault> {
  const out = {} as Record<ProgrammeTag, TagDefault>;
  for (const [tag, s] of spaceRecords(lib)) {
    out[tag] = { access: s.access, circ: s.circulation, bookable: s.bookable, role: s.role === 'anchor' ? 'anchor' : 'transient', ...(s.target_type ? { target: s.target_type } : {}), density: num(s.density_m2_per_person) };
  }
  return out;
}
/** ASHRAE 62.1 ceilings per tag (T5 / A), tags without one absent. */
export function ceilings(lib: ProgrammeLibrary): Partial<Record<ProgrammeTag, number>> {
  const out: Partial<Record<ProgrammeTag, number>> = {};
  for (const [tag, s] of spaceRecords(lib)) if (s.ceiling_m2_per_person) out[tag] = num(s.ceiling_m2_per_person);
  return out;
}
/** NECB schedule letter per tag. */
export function scheduleLetters(lib: ProgrammeLibrary): Record<ProgrammeTag, SpaceRecord['schedule']> {
  const out = {} as Record<ProgrammeTag, SpaceRecord['schedule']>;
  for (const [tag, s] of spaceRecords(lib)) out[tag] = s.schedule;
  return out;
}
/** Trip purpose name per tag (`purposeOfTag`). */
export function purposeNames(lib: ProgrammeLibrary): Partial<Record<ProgrammeTag, string>> {
  const out: Partial<Record<ProgrammeTag, string>> = {};
  for (const [tag, s] of spaceRecords(lib)) if (s.purpose) out[tag] = s.purpose;
  return out;
}
/** Dwell per visit of a tag (seconds). */
export const dwellOf = (lib: ProgrammeLibrary, tag: ProgrammeTag): number => num(spaceRecords(lib).get(tag)?.dwell_per_visit);

export interface ProfileShape {
  role: 'occupant' | 'visitor' | 'staff'; share: number; mobility: { impaired_share: number }; speed_class: string;
  presence: { own: number; other: number; aux: number; out: number }; access: AccessClass; host_required: boolean;
}
const profileOf = (p: ProfileVals): ProfileShape => ({
  role: p.role, share: num(p.share), mobility: { impaired_share: num(p.mobility.impaired_share) }, speed_class: p.speed_class,
  presence: { own: num(p.presence.own), other: num(p.presence.other), aux: num(p.presence.aux), out: num(p.presence.out) }, access: p.access, host_required: p.host_required,
});
/** The profiles of an entry's populations that carry one (today's profiles, fresh objects). */
export const entryProfiles = (lib: ProgrammeLibrary, id: EntryId): ProfileShape[] =>
  entryOf(lib, id).who.populations.filter((p) => p.profile).map((p) => profileOf(p.profile!));
/** §2.3 preset record → profiles: "office+unit-invited" = the office profiles (units take `invited` from their tag). */
export function presetProfiles(lib: ProgrammeLibrary, preset: 'office' | 'residential' | 'mixed-use'): ProfileShape[] {
  const from = lib.presets[preset].profiles_from;
  return entryProfiles(lib, from === 'office+unit-invited' ? 'office' : from);
}
/** Mixed-use entrance shares by kind (§2.3, A). */
export function entranceShares(lib: ProgrammeLibrary): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(lib.presets['mixed-use'].entrance_share ?? {})) out[k] = num(v);
  return out;
}

/** Area per auto place of a destination space (§1.2 "Places", A): the space record's `place_m2`, else 4 m². */
export function placeM2(lib: ProgrammeLibrary, tag: ProgrammeTag): number {
  const v = spaceRecords(lib).get(tag)?.place_m2;
  return v ? num(v) : 4;
}
/** Tags of `enclosed` programmes (§11.2 add-opening: a door, else an opening). */
export function enclosedTags(lib: ProgrammeLibrary): Set<ProgrammeTag> {
  const out = new Set<ProgrammeTag>();
  for (const [tag, s] of spaceRecords(lib)) if (s.enclosed) out.add(tag);
  return out;
}
/** Residential activities, visitors and couriers of the §9 table (records with `kind`), in library order. */
export const residentialActivities = (lib: ProgrammeLibrary) => entryOf(lib, 'residential').when.activities.filter((a) => a.kind !== undefined);

/**
 * §2.3 run-config block `residential` from the library Vals (owner 2026-10-22, D1–D10, step 3): per §9 id `per_unit_day`,
 * `dwell_s`, the hour profiles (weekday / weekend, absent when the activity has none) and every other param as a number.
 */
export function residentialBlock(lib: ProgrammeLibrary): { start_at_home: boolean; activities: Record<string, any>; visitors: Record<string, any>; couriers: Record<string, any> } {
  const out = { start_at_home: true, activities: {} as Record<string, any>, visitors: {} as Record<string, any>, couriers: {} as Record<string, any> };
  for (const a of residentialActivities(lib)) {
    const rec: Record<string, any> = { per_unit_day: num(a.per_unit_day), dwell_s: num(a.params?.dwell_s) };
    const wd = a.params?.profile_weekday, we = a.params?.profile_weekend;
    if (wd) rec.profile = { weekday: [...(wd.v as number[])], weekend: [...((we ?? wd).v as number[])] };
    for (const [k, v] of Object.entries(a.params ?? {})) if (k !== 'dwell_s' && k !== 'profile_weekday' && k !== 'profile_weekend') rec[k] = Array.isArray(v.v) ? [...v.v] : v.v;
    out[a.kind === 'activity' ? 'activities' : a.kind === 'visitor' ? 'visitors' : 'couriers'][a.id] = rec;
  }
  return out;
}
