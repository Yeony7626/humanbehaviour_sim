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
  { kit: 'sofa-group', tag: 'amenity', read_by: ['ui'], label: 'sofa and armchairs', options: m([2.0]), parts: m([0.7, 0.9]), dims: { sofa_len: m(2.0), armchair: m(0.8), seat_h: m(0.8) },
    note: 'sofa 2.0 × 0.9 m (use seat, capacity 2) + 2 armchairs 0.8 × 0.8 m (use seat); the low table is not drawn yet' },
  { kit: 'reception-counter', tag: 'reception', read_by: ['ui'], label: 'reception counter', options: m([2.0]), dims: { counter_len: m(2.0), counter_depth: m(0.8), counter_h: m(1.05) },
    note: 'counter 2.0 × 0.8 m facing the main threshold (use counter), 1.5 m front clear; the existing counter target is moved' },
];
