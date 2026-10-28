// Layout kits and clearances (spec §6 "layout generator", §11.4.2; owner 2026-10-22, suggest layouts). Pure data: no I/O,
// no clock, no randomness. Every value is A (assumption) until the P6 review decides sizes and clearances.
import type { ProgrammeTag } from '../plan/schema';
import { LIBRARY } from '../programmes/library';
import type { ProgrammeLibrary, Val } from '../programmes/types';

/** `layout.clear` (§11.4.2), one table. */
export const LAYOUT_CLEAR = {
  aisle_secondary_m: 1.0,
  aisle_primary_m: 1.2,
  turning_m: 1.5,
  egress_clear_m: 1.1,
  door_side_m: 0.3,
  door_depth_m: 1.5,
  counter_front_m: 1.5,
  window_band_m: 1.0,
  window_height_m: 1.1,
  /** A place's chair zone (m): its target must lie within this of the connected aisle + keep-clear union. */
  chair_zone_m: 0.7,
} as const;

export type KitKind = 'bench-double' | 'bench-single' | 'desk-room' | 'table' | 'counter-tables' | 'sofa-group' | 'reception-counter'
  | 'parcel-shelves' | 'laundry-bank' | 'bins' | 'bike-racks' | 'gym-floor';
export const KIT_KINDS: readonly KitKind[] = ['bench-double', 'bench-single', 'desk-room', 'table', 'counter-tables', 'sofa-group', 'reception-counter', 'parcel-shelves', 'laundry-bank', 'bins', 'bike-racks', 'gym-floor'];
/** Row kits (step 3, §11.4 S3): items against the anchor wall, a clear strip in front, one equipment place per slot. */
export const ROW_KITS: ReadonlySet<KitKind> = new Set(['parcel-shelves', 'laundry-bank', 'bins', 'bike-racks', 'gym-floor']);

/**
 * One kit (§11.4.2 table). `options` = the kit options (pitch of one place along a row, m); `parts` = the band depths
 * across a row from the anchor side (m); `dims` = the kit's other sizes (m). Geometry in m.
 */
export interface Kit {
  tag: ProgrammeTag;
  kit: KitKind;
  options: readonly number[];
  parts: readonly number[];
  dims: Readonly<Record<string, number>>;
  /** Not offered to a room whose label matches (A, step 3). */
  unless_label?: string;
}

const nums = (v: Val | undefined): number[] => (v === undefined ? [] : typeof v.v === 'number' ? [v.v] : [...v.v]);
const one = (v: Val): number => nums(v)[0];

/** The kits of one library, in entry order then kit order (the canonical enumeration order of §11.4.3 step 3). */
export function kitsOf(lib: ProgrammeLibrary): Kit[] {
  const out: Kit[] = [];
  for (const e of lib.entries) for (const k of e.kits ?? [])
    out.push({ tag: k.tag, kit: k.kit, options: nums(k.options), parts: nums(k.parts), dims: Object.fromEntries(Object.entries(k.dims).map(([n, v]) => [n, one(v)])), ...(k.unless_label ? { unless_label: k.unless_label } : {}) });
  return out;
}

/** Stage S2: the kits live in the library entries (§11.5 field `kits`) with the S1 values. */
export const layoutKits: readonly Kit[] = kitsOf(LIBRARY);
