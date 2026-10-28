// Furniture kits of the layout generator as library data (spec §11.4.2, §11.5 field `kits`; owner 2026-10-22, suggest
// layouts, stage S2). Every number is a Val; every value is A (assumption) until the P6 review decides sizes and
// clearances. read_by ["ui"]: the generator runs from the UI (Suggest layouts, Furnish by rule); no run reads a kit.
import type { KitRecord } from './types';
import { asm } from './val';

const A = 'suggest layouts kit, §11.4.2 (A)';
const m = (v: number | number[]) => asm(v, 'm', A);

/** Office kits in table order (the §11.4.3 enumeration order). */
export const OFFICE_KITS: KitRecord[] = [
  { kit: 'bench-double', tag: 'open-plan', read_by: ['ui'], label: 'double benches', options: m([1.6, 1.4]), parts: m([0.7, 0.8, 0.8, 0.7]), dims: { desk_h: m(0.75) },
    note: 'desk 1.6 (1.4) × 0.8 m, back-to-back pairs (use none); chair zone 0.7 m; desk target, assigned' },
  { kit: 'bench-single', tag: 'open-plan', read_by: ['ui'], label: 'single benches', options: m([1.6]), parts: m([0.7, 0.8]), dims: { desk_h: m(0.75) },
    note: 'desk 1.6 × 0.8 m in single rows (use none)' },
  { kit: 'desk-room', tag: 'cellular', read_by: ['ui'], label: 'desks on the far wall', options: m([1.6]), parts: m([0.8, 0.7]), dims: { desk_h: m(0.75) },
    note: 'one desk 1.6 × 0.8 m per place along the wall farthest from the door (use none)' },
  { kit: 'table', tag: 'meeting', read_by: ['ui'], label: 'meeting table', options: m([0.7]), parts: m([0.7, 1.0, 0.7]), dims: { table_h: m(0.75), table_end: m(0.3) },
    note: 'table L = ⌈n/2⌉ × 0.7 + 0.3 m × 1.0 m (use gathering); seats both sides, shared' },
  { kit: 'counter-tables', tag: 'cafe-kitchen', read_by: ['ui'], label: 'counter and two-seat tables', options: m([1.6]), parts: m([0.7, 0.8, 0.7]),
    dims: { counter_len: m(3.0), counter_depth: m(0.6), counter_h: m(1.05), table_w: m(0.8), table_h: m(0.75) },
    note: 'counter 3.0 × 0.6 m (use counter) with a 1.5 m front clear; the existing counter target is moved; tables 0.8 × 0.8 m at 1.6 m pitch (use seat, capacity 2)' },
  { kit: 'reception-counter', tag: 'reception', read_by: ['ui'], label: 'reception counter', options: m([2.0]), dims: { counter_len: m(2.0), counter_depth: m(0.8), counter_h: m(1.05) },
    note: 'counter 2.0 × 0.8 m facing the main threshold (use counter), 1.5 m front clear; the existing counter target is moved' },
];

/** The lounge kit (§11.4.2): moved from the office entry to the residential entry in step 3; values and order unchanged. */
const SOFA_GROUP: KitRecord = { kit: 'sofa-group', tag: 'amenity', read_by: ['ui'], label: 'sofa and armchairs', options: m([2.0]), parts: m([0.7, 0.9]), dims: { sofa_len: m(2.0), armchair: m(0.8), seat_h: m(0.8) },
  note: 'sofa 2.0 × 0.9 m (use seat, capacity 2) + 2 armchairs 0.8 × 0.8 m (use seat); the low table is not drawn yet' };

const R = 'residential kit, §11.4 S3 (A)';
const r = (v: number | number[]) => asm(v, 'm', R);
/**
 * Residential kits (§11.4 "Residential kits and zones", stage S3; owner 2026-10-22, D1–D10, step 3). Row kits: `options` =
 * the length of one slot along the row, `parts` = [item depth from the wall], `dims.front` = the clear strip in front of a
 * row (an aisle), `dims.target` = the place's distance from the item face (inside that strip), `dims.h` = item height. The
 * gym kit is not offered to a room labelled "Lounge" (`unless_label`, A: the lounge sense of an amenity room). Elements are
 * `use: "none"` (tier 2). All values A.
 */
export const RESIDENTIAL_KITS: KitRecord[] = [
  { kit: 'parcel-shelves', tag: 'parcel-room', read_by: ['ui'], label: 'parcel shelves', options: r([1.2]), parts: r([0.45]), dims: { h: r(1.8), front: r(1.0), target: r(0.8) },
    note: 'shelving 0.45 m deep, h 1.8, along the walls away from the door; one equipment place 0.8 m in front of each 1.2 m run' },
  { kit: 'laundry-bank', tag: 'laundry', read_by: ['ui'], label: 'washer / dryer pairs', options: r([0.7, 1.4]), parts: r([0.7]), dims: { h: r(1.8), h_pair: r(0.9), front: r(1.0), target: r(0.8) },
    note: 'pairs 0.7 × 0.7 m stacked h 1.8 (option 1) or side by side 1.4 × 0.7 h 0.9 (option 2, under the window band); one place per pair 0.8 m in front; the folding table is not drawn yet' },
  { kit: 'bins', tag: 'garbage-room', read_by: ['ui'], label: 'garbage and recycling carts', options: r([0.8]), parts: r([1.0]), dims: { h: r(1.2), front: r(1.5), target: r(0.75) },
    note: 'carts 0.8 × 1.0 m, one per stream, with a 1.5 m pull-out clear; one place per cart' },
  { kit: 'bike-racks', tag: 'bike-room', read_by: ['ui'], label: 'vertical bike racks', options: r([2.4]), parts: r([1.2]), dims: { pitch: r(0.6), h: r(1.8), front: r(1.5), target: r(0.75) },
    note: 'vertical racks at 0.6 m pitch, 1.2 m deep, with a 1.5 m aisle; one place per 4 racks' },
  { kit: 'gym-floor', tag: 'amenity', read_by: ['ui'], label: 'gym machines', options: r([0.9]), parts: r([2.0]), dims: { h: r(1.5), front: r(1.0), target: r(0.5) }, unless_label: '^lounge$',
    note: 'machines 2.0 × 0.9 m in rows, 1.0 m apart; one place per machine' },
  SOFA_GROUP,
];
