// Programme library, entry 2: residential (spec §11.5; owner 2026-10-22, D1–D10, step 2; step 3 activates it, owner
// 2026-10-22, D1–D10, step 3). Legacy: today's unit, parcel-room and amenity tag records, today's resident profile and
// elevator.residential. Step 3 (status active): the four shared-room tags (laundry, garbage-room, bike-room, storage), the
// §9 activity table (trips outside the unit, visitors, couriers), `who_may_enter` (access groups, §1.4), the §11.5.1
// problem types and the residential moves. Values: research-residential-mixed-use.md §1, [v] reads `derived` / `sourced`,
// [s] reads `assumption` with the RM id kept in `ref`; hour-band profiles and dwells are A (§9). Pure data.
import type { ActivityRecord, MoveRecord, ProgrammeEntry, Reader, SpaceRecord, Val } from './types';
import { asm, der, src } from './val';
import { RESIDENTIAL_KITS } from './kits';

const LOADER: Reader[] = ['loader', 'sim', 'diagnosis', 'ui'];
const SIM: Reader[] = ['sim', 'config', 'diagnosis'];
const DIAG: Reader[] = ['diagnosis'];
/** Numbered-suffix allowance ("Laundry 2", "Bike-1"): active on the step-3 patterns (§1.4 D8; the legacy patterns stay frozen). */
const N = '([ -]?\\d+[A-Z]?)?';
const skeletonSpace = (name: string, patterns: string[], note?: string): SpaceRecord => ({
  tag: null, step2_tag: 'other', name, synonyms: patterns.map((pattern) => ({ pattern })), role: 'transient', access: 'occupant',
  circulation: false, bookable: false, target_type: 'equipment', density_m2_per_person: asm(100, 'm²/person', undefined, { note: 'as other' }),
  schedule: 'A', exposure: 'neutral', read_by: [], ...(note ? { note } : {}),
});
/** A step-3 shared room (§1.4 D8): groups [resident, staff] (A), class `staff` for ladder readers (A), equipment places. */
const sharedRoom = (tag: SpaceRecord['tag'], name: string, patterns: string[], place: number, note: string): SpaceRecord => ({
  tag, name, synonyms: patterns.map((pattern) => ({ pattern })), role: 'transient', access: 'staff', groups: ['resident', 'staff'],
  circulation: false, bookable: false, target_type: 'equipment',
  density_m2_per_person: asm(100, 'm²/person', undefined, { note: 'as other; not an occupancy room' }),
  ceiling_m2_per_person: asm(place, 'm²/person', undefined, { note: 'one person per place (place_m2), A' }),
  schedule: 'A', exposure: 'neutral', purpose: 'other', place_m2: asm(place, 'm²/place', undefined, { note }), enclosed: true, read_by: LOADER,
});

/** Hour-band profile (§9 table): `bands` = [from h, to h, share]; each band's share is spread evenly over its hours. */
function bands(...b: [number, number, number][]): number[] {
  const out = new Array<number>(24).fill(0);
  for (const [h0, h1, s] of b) for (let h = h0; h < h1; h++) out[h] += s / (h1 - h0);
  return out.map((x) => Math.round(x * 1e12) / 1e12);
}
const prof = (v: number[], note: string): Val => asm(v, 'share of the day per hour', undefined, { note });

const PARCEL = bands([7, 9, 0.1], [9, 17, 0.2], [17, 20, 0.5], [20, 23, 0.2]);
/** §9 activity record: rate per unit per day, dwell, hour profiles (weekday / weekend). */
const act = (id: string, to: string, kind: 'activity' | 'visitor' | 'courier', rate: Val, dwell: Val, wd: number[] | null, we: number[] | null, extra: Partial<ActivityRecord> = {}): ActivityRecord => ({
  id, to, kind, timing: kind === 'activity' ? 'constant-rate' : 'visit', per_unit_day: rate,
  params: { dwell_s: dwell, ...(wd ? { profile_weekday: prof(wd, '§9 hour bands (A)') } : {}), ...(we ? { profile_weekend: prof(we, '§9 hour bands, weekend (A)') } : {}), ...(extra.params ?? {}) },
  ...(extra.note ? { note: extra.note } : {}), ...(extra.chain ? { chain: extra.chain } : {}), read_by: SIM,
});

const activities: ActivityRecord[] = [
  { id: 'elevator', to: 'elevator-lobby', label: 'elevator.residential', timing: 'window',
    params: { interval_s: der(60, 's', 'S12 residential interval < 50–70 s (D)'), awt_s: src([25, 42], 's', 'S12'), two_way_5min: src([0.05, 0.08], 'share of population / 5 min', 'S12') },
    read_by: ['config', 'sim', 'ui'], legacy: true },
  act('parcel-pickup', 'parcel-room', 'activity', der(0.2, 'pickups/unit/day', 'RM-1 [v] 0.18–0.29 parcels/unit/day ÷ 1.2 per pickup (A); RM-3 [v]', { read: 'v' }),
    asm(60, 's', undefined, { note: 'parcel-room visit 30–180 s (research Assump); the legacy dwell_per_visit 120 s stays for the office hash' }), PARCEL, PARCEL,
    { chain: 'next-return', note: 'if nobody of the unit is home, chained to the next return (a stop on the way in)' }),
  act('mail-check', 'parcel-room', 'activity', asm(0.5, 'visits/unit/day', 'RM-6', { read: 's' }), asm(30, 's'), PARCEL, PARCEL,
    { params: { merge_s: asm(3600, 's', undefined, { note: 'merged with a parcel pickup by the same resident within 60 min' }) } }),
  act('garbage', 'garbage-room', 'activity', der(3 / 7, 'trips/unit/day', 'RM-7 [v] volume per unit + A litres per trip: 3 trips a week ÷ 7'), asm(60, 's'),
    bands([7, 9, 0.3], [17, 21, 0.5], [21, 23, 0.2]), bands([7, 9, 0.3], [17, 21, 0.5], [21, 23, 0.2])),
  act('laundry', 'laundry', 'activity', der(1.5 / 7, 'sessions/unit/day', 'RM-8 [v] loads per week; RM-9 [s] ratio: 1.5 sessions a week ÷ 7'), asm(180, 's', undefined, { note: 'per visit; 3 visits a session' }),
    bands([18, 22, 1]), bands([9, 18, 1]),
    { params: { visits: asm(3, 'visits/session'), washer_s: asm(1800, 's', 'RM-10', { read: 's' }), dryer_s: asm(2700, 's', 'RM-10', { read: 's' }),
      lead_s: asm(600, 's', undefined, { note: 'a resident leaves home this long before each scheduled visit and waits there for its start (coding agent, A)' }) } }),
  act('gym', 'amenity', 'activity', der(0.12, 'visits/unit/day', 'RM-5 [v] exercise time use + A share using a building gym', { read: 'v' }), der(2700, 's', 'RM-5 [v] + A'),
    bands([6, 9, 0.5], [17, 21, 0.5]), bands([9, 18, 1])),
  act('amenity-lounge', 'amenity', 'activity', asm(0.05, 'visits/unit/day'), asm(3600, 's'), bands([18, 23, 1]), bands([12, 23, 1])),
  act('bike', 'bike-room', 'activity', asm(0.25, 'visits/unit/day', 'RM-11 RM-12', { read: 's' }), asm(90, 's'), null, null,
    { chain: 'departure-or-return', note: 'always chained to a departure or return of the unit’s residents, chosen uniformly; no hour profile' }),
  act('social-visitor', 'unit', 'visitor', asm(0.08, 'visitors/unit/day', 'RM-13', { read: 's' }), asm(7200, 's'),
    bands([12, 17, 0.3], [17, 22, 0.7]), bands([11, 22, 1]), { note: 'arrives from street, only while a host is home; invited to the host unit' }),
  act('service-visitor', 'unit', 'visitor', asm(0.05, 'visitors/unit/day'), asm(3600, 's'), bands([9, 17, 1]), bands([9, 17, 1])),
  act('food-courier', 'unit door', 'courier', asm(0.08, 'visits/unit/day'), asm(180, 's'), bands([11, 14, 0.3], [17, 21, 0.7]), bands([11, 14, 0.3], [17, 21, 0.7]),
    { params: { door_offset_m: asm(0.6, 'm', undefined, { note: 'waits 0.6 m outside the unit door, corridor side; never enters the unit' }) } }),
  act('parcel-courier', 'parcel-room', 'courier', der(0.12, 'visits/unit/day', 'RM-3 [v] deliveries per unit', { read: 'v' }), asm(300, 's'),
    bands([7, 9, 0.1 * 2 / 3], [9, 18, 0.6], [18, 21, 0.3], [21, 22, 0.1 / 3]), bands([7, 9, 0.1 * 2 / 3], [9, 18, 0.6], [18, 21, 0.3], [21, 22, 0.1 / 3]),
    { note: 'time-of-day blend 60 / 30 / 10 (A; RM-1 vs RM-3 conflict, both extremes in assumed); from loading, else street' }),
];

const mv = (id: string, problem_kind: string, text: string, effect: string, template: string, extra: Partial<MoveRecord> = {}): MoveRecord =>
  ({ id, problem_kind, text, effect, template, ...extra, read_by: DIAG });
/** Residential move texts (§11.5.1; A): new library records, worded by the residential nouns (never "desk" / "working day"). */
const moves: MoveRecord[] = [
  mv('res-overfull-grow', 'overfull', 'Grow the {name} to about {n} places', 'the peak fits the places (estimated)', 'grow-room'),
  mv('res-overfull-places', 'overfull', 'Add {n} places in the {name}', 'the peak fits the places (estimated)', 'add-places', { params: { N: asm(3, 'places') } }),
  mv('res-overfull-amenity', 'overfull', 'Add a second {label} near the homes that use it', 'splits the peak across two rooms (estimated)', 'add-amenity'),
  mv('res-overfull-suggest', 'overfull', 'Suggest layouts for the {name}', 'rule-generated layouts ranked by the simulation', 'suggest-layouts'),
  mv('res-far-amenity', 'far', 'Add a {label} nearer the homes', 'shortens every trip to it (estimated)', 'add-amenity'),
  mv('res-far-new', 'far', 'Move the {label} next to the lift lobby', 'shortens every trip to it (estimated)', 'new-plan'),
  mv('res-through-screen', 'through-dwell', 'Screen the {name} from the walk with 1.5 m screens', 'separates passing people from those who stay (estimated)', 'element',
    { params: { length: asm(3.2, 'm') } }),
  mv('res-through-opening', 'through-dwell', 'Add an opening so the walk bypasses the {name}', 'passing people no longer cross it (estimated)', 'add-opening'),
  mv('res-through-walkway', 'through-dwell', 'Keep a clear 1.5–1.8 m walkway past the {name}', 'passing people stop clashing with those who stay (estimated)', 'clear-walkway', { params: { width: asm(1.6, 'm') } }),
  mv('res-exposed-screen', 'exposed', 'Screen the {name} entries from the route with a frosted screen', 'fewer passers see into the homes (estimated)', 'element',
    { params: { length: asm(1.5, 'm') } }),
  mv('res-exposed-opening', 'exposed', 'Add an opening that moves the route away from the {name}', 'fewer passers walk past the homes (estimated)', 'add-opening'),
  mv('res-pinch-widen', 'pinch', 'Widen the door{to}, or add a second opening', 'the queue clears faster (estimated)', 'widen-door', { params: { by: asm(0.3, 'm') } }),
  mv('res-pinch-opening', 'pinch', 'Add an opening beside the {name}', 'splits the flow (estimated)', 'add-opening'),
  mv('res-pinch-walkway', 'pinch', 'Keep a clear 1.5–1.8 m walkway through the {name}', 'passing people stop clashing (estimated)', 'clear-walkway', { params: { width: asm(1.6, 'm') } }),
  mv('res-pinch-service', 'pinch', 'Add a second service point', 'halves the queue at the busiest time (estimated)', 'add-service-point'),
  mv('res-pinch-lift', 'pinch', 'Add a lift car or a second lift bank', 'shorter waits at the lift stops (estimated)', 'new-plan'),
  mv('res-egress-stair', 'egress', 'Add an exit stair near {side}', 'brings the {noun} under {limit} m (estimated)', 'new-plan'),
  mv('res-egress-core', 'egress', 'Move the core toward {side}', 'shortens every route on that side (estimated)', 'new-plan'),
  mv('res-vertical-car', 'vertical-wait', 'Add a lift car or shorten the lift interval', 'brings the wait toward the benchmark (estimated)', 'new-plan'),
];

export const RESIDENTIAL: ProgrammeEntry = {
  id: 'residential',
  name: 'Residential',
  status: 'active',
  who: {
    populations: [
      { id: 'resident', role: 'resident', from: 'anchor', anchor_tags: ['unit'], read_by: ['config', 'sim'], legacy: true,
        note: 'today’s single resident profile (A): access invited, as unit rooms',
        profile: { role: 'occupant', share: asm(1, 'share'), mobility: { impaired_share: asm(0, 'share') }, speed_class: 'mixed',
          presence: { own: asm(0.9, 'share'), other: asm(0, 'share'), aux: asm(0.05, 'share'), out: asm(0.05, 'share') }, access: 'invited', host_required: false } },
      { id: 'social-visitor', role: 'visitor', from: 'street', anchor_tags: ['unit'], read_by: SIM },
      { id: 'service-visitor', role: 'visitor', from: 'street', anchor_tags: ['unit'], read_by: SIM },
      { id: 'food-courier', role: 'courier', from: 'street', anchor_tags: ['unit'], read_by: SIM },
      { id: 'parcel-courier', role: 'courier', from: 'lane', anchor_tags: ['parcel-room'], read_by: SIM },
    ],
  },
  what_where: {
    spaces: [
      { tag: 'unit', name: 'dwelling unit', synonyms: [{ pattern: '^(unit|suite|apartment|studio)( \\w+)?$', legacy_index: 13 }],
        role: 'anchor', access: 'invited', circulation: false, bookable: false, target_type: 'seat',
        density_m2_per_person: asm(25, 'm²/person', undefined, { note: 'capacity by the CoV bedroom rule (T10), not density' }),
        schedule: 'G', exposure: 'sensitive', purpose: 'desk', enclosed: true, read_by: LOADER, legacy: true },
      { tag: 'parcel-room', name: 'parcel / mail room', synonyms: [{ pattern: '^(parcel|parcel room|mail ?room)$', legacy_index: 11 }],
        role: 'transient', access: 'occupant', circulation: false, bookable: false, target_type: 'equipment',
        density_m2_per_person: asm(100, 'm²/person'), ceiling_m2_per_person: asm(10, 'm²/person', undefined, { note: 'no 62.1 row; one station per 5–10 m²' }),
        schedule: 'A', dwell_per_visit: asm(120, 's', undefined, { note: 'legacy value kept for the office hash; residential trips read activities.parcel-pickup.dwell_s (§2.3)' }),
        exposure: 'neutral', purpose: 'other', place_m2: asm(4, 'm²/place'), enclosed: true, read_by: LOADER, legacy: true },
      { tag: 'amenity', name: 'residential amenity', synonyms: [{ pattern: '^(amenity|amenity room|gym|party room)$', legacy_index: 12 }, { pattern: '^lounge$' }],
        role: 'transient', access: 'occupant', circulation: false, bookable: false, target_type: 'seat',
        density_m2_per_person: src(10, 'm²/person', 'T9 NECB 2020 Table A-8.4.3.3, lounge'),
        ceiling_m2_per_person: der(3.7, 'm²/person', 'T5 ASHRAE 62.1 Table 6-1 break room 3.7 applied to an amenity room (A)'),
        schedule: 'C', dwell_per_visit: asm(2700, 's'), exposure: 'neutral', purpose: 'other', read_by: LOADER, legacy: true },
      sharedRoom('laundry', 'laundry', [`^(laundry|laundry room)${N}$`], 3, 'one washer / dryer pair per 3 m² (A)'),
      sharedRoom('garbage-room', 'garbage / recycling', [`^(garbage|recycling|garbage room|recycling room|refuse room|garbage and recycling)${N}$`], 4, 'one cart per 4 m² (A)'),
      sharedRoom('bike-room', 'bike room', [`^(bike room|bicycle room|bike storage|bicycle storage)${N}$`], 6, 'one rack group per 6 m² (A)'),
      sharedRoom('storage', 'storage / lockers', [`^(storage|storage room|lockers?|storage lockers?)${N}$`], 6, 'one locker bank per 6 m² (A)'),
      skeletonSpace('mail room', [], '"mail room" resolves to parcel-room (active legacy synonym); a mail zone is a parcel-room programme zone'),
    ],
  },
  when: { activities },
  kits: RESIDENTIAL_KITS,
  who_may_enter: {
    extra_groups: { 'parcel-room': ['courier'] },
    population_groups: { resident: ['resident'], 'social-visitor': ['visitor'], 'service-visitor': ['visitor'], 'food-courier': ['courier'], 'parcel-courier': ['courier'] },
  },
  judge: {
    nouns: { anchor: 'unit', anchors: 'units', place: 'home', places: 'homes', day: 'day' },
    questions: [],
    benchmarks: [
      { key: 'lift_awt', value: src(42, 's', 'S12'), applies_to: 'lift_wait_mean_s', read_by: [], legacy: true, note: 'read through generic.thresholds.lift_awt_residential' },
    ],
    problems: ['overfull', 'far', 'through-dwell', 'exposed', 'pinch', 'egress', 'vertical-wait', 'encounter'],
    moves,
    egress_origins: 'all',
    purpose_label: { desk: 'to home' },
    assumed: ['radius-1.2', 'radius-1.8', 'speed-0.9', 'speed-1.1', 'parcels-0.6', 'parcels-1.6', 'courier-day', 'courier-evening', 'laundry-1.0', 'laundry-2.5'],
  },
};
