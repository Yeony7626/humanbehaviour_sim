// Layout kits and clearances (spec §6 "layout generator", §11.4.2; owner 2026-10-22, suggest layouts). Pure data: no I/O,
// no clock, no randomness. Every value is A (assumption) until the P6 review decides sizes and clearances.
import type { ProgrammeTag } from '../plan/schema';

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

export type KitKind = 'bench-double' | 'bench-single' | 'desk-room' | 'table' | 'counter-tables' | 'sofa-group' | 'reception-counter';
export const KIT_KINDS: readonly KitKind[] = ['bench-double', 'bench-single', 'desk-room', 'table', 'counter-tables', 'sofa-group', 'reception-counter'];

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
}

/** The kits in table order (the canonical enumeration order of §11.4.3 step 3 starts with this order). */
export const OFFICE_KITS: readonly Kit[] = [
  { tag: 'open-plan', kit: 'bench-double', options: [1.6, 1.4], parts: [0.7, 0.8, 0.8, 0.7], dims: { desk_h: 0.75 } },
  { tag: 'open-plan', kit: 'bench-single', options: [1.6], parts: [0.7, 0.8], dims: { desk_h: 0.75 } },
  { tag: 'cellular', kit: 'desk-room', options: [1.6], parts: [0.8, 0.7], dims: { desk_h: 0.75 } },
  { tag: 'meeting', kit: 'table', options: [0.7], parts: [0.7, 1.0, 0.7], dims: { table_h: 0.75, table_end: 0.3 } },
  { tag: 'cafe-kitchen', kit: 'counter-tables', options: [1.6], parts: [0.7, 0.8, 0.7], dims: { counter_len: 3.0, counter_depth: 0.6, counter_h: 1.05, table_w: 0.8, table_h: 0.75 } },
  { tag: 'amenity', kit: 'sofa-group', options: [2.0], parts: [0.7, 0.9], dims: { sofa_len: 2.0, armchair: 0.8, seat_h: 0.8 } },
  { tag: 'reception', kit: 'reception-counter', options: [2.0], parts: [], dims: { counter_len: 2.0, counter_depth: 0.8, counter_h: 1.05 } },
];

export const layoutKits: readonly Kit[] = OFFICE_KITS;
