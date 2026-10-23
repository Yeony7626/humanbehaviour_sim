// Programme library, entry 2: residential (spec §11.5; owner 2026-10-22, D1–D10, step 2). Active: today's unit,
// parcel-room and amenity tag records, today's resident profile and elevator.residential. Skeleton (read_by [], steps
// 3–4): the research-note values (research-residential-mixed-use.md §1), [v] reads `derived` / `sourced`, [s] reads
// `assumption` with the RM id kept in `ref`. Pure data.
import type { ProgrammeEntry, Reader, SpaceRecord } from './types';
import { asm, der, src } from './val';

const LOADER: Reader[] = ['loader', 'sim', 'diagnosis', 'ui'];
/** Numbered-suffix allowance ("Laundry 2", "Bike-1"): skeleton patterns only until steps 3–4 (§11.5, A). */
const N = '([ -]?\\d+[A-Z]?)?';
const skeletonSpace = (name: string, patterns: string[], note?: string): SpaceRecord => ({
  tag: null, step2_tag: 'other', name, synonyms: patterns.map((pattern) => ({ pattern })), role: 'transient', access: 'occupant',
  circulation: false, bookable: false, target_type: 'equipment', density_m2_per_person: asm(100, 'm²/person', undefined, { note: 'as other' }),
  schedule: 'A', exposure: 'neutral', read_by: [], ...(note ? { note } : {}),
});

export const RESIDENTIAL: ProgrammeEntry = {
  id: 'residential',
  name: 'Residential',
  status: 'skeleton',
  who: {
    populations: [
      { id: 'resident', role: 'resident', from: 'anchor', anchor_tags: ['unit'], read_by: ['config', 'sim'], legacy: true,
        note: 'today’s single resident profile (A): access invited, as unit rooms',
        profile: { role: 'occupant', share: asm(1, 'share'), mobility: { impaired_share: asm(0, 'share') }, speed_class: 'mixed',
          presence: { own: asm(0.9, 'share'), other: asm(0, 'share'), aux: asm(0.05, 'share'), out: asm(0.05, 'share') }, access: 'invited', host_required: false } },
      { id: 'social-visitor', role: 'visitor', from: 'street', anchor_tags: ['unit'], read_by: [] },
      { id: 'service-visitor', role: 'visitor', from: 'street', anchor_tags: ['unit'], read_by: [] },
      { id: 'food-courier', role: 'courier', from: 'street', anchor_tags: ['unit'], read_by: [] },
      { id: 'parcel-courier', role: 'courier', from: 'lane', anchor_tags: ['parcel-room'], read_by: [] },
    ],
  },
  what_where: {
    spaces: [
      { tag: 'unit', name: 'dwelling unit', synonyms: [{ pattern: '^(unit|suite|apartment|studio)( \\w+)?$', legacy_index: 13 }],
        role: 'anchor', access: 'invited', circulation: false, bookable: false, target_type: 'seat',
        density_m2_per_person: asm(25, 'm²/person', undefined, { note: 'capacity by the CoV bedroom rule (T10), not density' }),
        schedule: 'G', exposure: 'sensitive', purpose: 'desk', read_by: LOADER, legacy: true },
      { tag: 'parcel-room', name: 'parcel / mail room', synonyms: [{ pattern: '^(parcel|parcel room|mail ?room)$', legacy_index: 11 }],
        role: 'transient', access: 'occupant', circulation: false, bookable: false, target_type: 'equipment',
        density_m2_per_person: asm(100, 'm²/person'), ceiling_m2_per_person: asm(10, 'm²/person', undefined, { note: 'no 62.1 row; one station per 5–10 m²' }),
        schedule: 'A', dwell_per_visit: asm(120, 's', undefined, { note: 'step 3 decides between this and the skeleton 60 s' }),
        exposure: 'neutral', purpose: 'other', read_by: LOADER, legacy: true },
      { tag: 'amenity', name: 'residential amenity', synonyms: [{ pattern: '^(amenity|amenity room|gym|party room)$', legacy_index: 12 }, { pattern: '^lounge$' }],
        role: 'transient', access: 'occupant', circulation: false, bookable: false, target_type: 'seat',
        density_m2_per_person: src(10, 'm²/person', 'T9 NECB 2020 Table A-8.4.3.3, lounge'),
        ceiling_m2_per_person: der(3.7, 'm²/person', 'T5 ASHRAE 62.1 Table 6-1 break room 3.7 applied to an amenity room (A)'),
        schedule: 'C', dwell_per_visit: asm(2700, 's'), exposure: 'neutral', purpose: 'other', read_by: LOADER, legacy: true },
      skeletonSpace('laundry', [`^(laundry|laundry room)${N}$`]),
      skeletonSpace('garbage / recycling', [`^(garbage|recycling|garbage room|recycling room|refuse room|garbage and recycling)${N}$`]),
      skeletonSpace('bike room', [`^(bike room|bicycle room|bike storage|bicycle storage)${N}$`]),
      skeletonSpace('storage / lockers', [`^(storage|storage room|lockers?|storage lockers?)${N}$`]),
      skeletonSpace('mail room', [], 'today "mail room" resolves to parcel-room (active legacy synonym); no competing pattern in step 2'),
    ],
  },
  when: {
    activities: [
      { id: 'elevator', to: 'elevator-lobby', label: 'elevator.residential', timing: 'window',
        params: { interval_s: der(60, 's', 'S12 residential interval < 50–70 s (D)'), awt_s: src([25, 42], 's', 'S12'), two_way_5min: src([0.05, 0.08], 'share of population / 5 min', 'S12') },
        read_by: ['config', 'sim', 'ui'], legacy: true },
      { id: 'parcel-pickup', to: 'parcel-room', timing: 'constant-rate', per_unit_day: der(0.2, 'pickups/unit/day', 'RM-1 [v] 0.18–0.29 parcels/unit/day ÷ 1.2 per pickup (A); RM-3 [v]', { read: 'v' }), read_by: [] },
      { id: 'mail-check', to: 'mail room', timing: 'constant-rate', per_unit_day: asm(0.5, 'visits/unit/day', 'RM-6', { read: 's' }), read_by: [] },
      { id: 'garbage', to: 'garbage / recycling', timing: 'constant-rate', params: { per_week: der(3, 'trips/unit/week', 'RM-7 [v] volume per unit + A litres per trip', { read: 'v' }) }, read_by: [] },
      { id: 'laundry', to: 'laundry', timing: 'constant-rate',
        params: { sessions_per_week: der(1.5, 'sessions/unit/week', 'RM-8 [v] loads per week; RM-9 [s]'), visits_per_session: asm(3, 'visits/session') }, read_by: [] },
      { id: 'gym', to: 'amenity', timing: 'constant-rate', per_unit_day: der(0.12, 'visits/unit/day', 'RM-5 [v] exercise time use + A share using a building gym', { read: 'v' }),
        params: { dwell_s: der(2700, 's', 'RM-5 [v] + A') }, read_by: [] },
      { id: 'amenity-lounge', to: 'amenity', timing: 'constant-rate', per_unit_day: asm(0.05, 'visits/unit/day'), params: { dwell_s: asm(3600, 's') }, read_by: [] },
      { id: 'bike-room', to: 'bike room', timing: 'constant-rate', per_unit_day: asm(0.25, 'visits/unit/day', 'RM-11 RM-12', { read: 's' }), params: { dwell_s: asm(90, 's') }, read_by: [] },
      { id: 'social-visitors', to: 'unit', timing: 'visit', per_unit_day: asm(0.08, 'visitors/unit/day', 'RM-13', { read: 's' }), params: { dwell_s: asm(7200, 's') }, read_by: [] },
      { id: 'service-visitors', to: 'unit', timing: 'visit', per_unit_day: asm(0.05, 'visitors/unit/day'), read_by: [] },
      { id: 'food-couriers', to: 'unit', timing: 'visit', per_unit_day: asm(0.08, 'visits/unit/day'), params: { dwell_s: asm(180, 's') }, read_by: [] },
      { id: 'parcel-couriers', to: 'parcel-room', timing: 'visit', per_unit_day: der(0.12, 'visits/unit/day', 'RM-3 [v] deliveries per unit', { read: 'v' }),
        params: {
          dwell_s: asm(300, 's'),
          time_blend: asm([0.6, 0.3, 0.1], 'share (morning / afternoon / evening)', 'RM-1 RM-3', { note: 'RM-1 vs RM-3 conflict; both extremes in assumed' }),
        }, read_by: [] },
      { id: 'parcel-room-dwell', to: 'parcel-room', timing: 'visit', params: { dwell_s: asm(60, 's', undefined, { note: 'today’s active 120 s stays until step 3' }) }, read_by: [] },
    ],
  },
  who_may_enter: null,
  judge: {
    nouns: { anchor: 'unit', anchors: 'units', place: 'home', places: 'homes', day: 'day' },
    questions: [],
    benchmarks: [
      { key: 'lift_awt', value: src(42, 's', 'S12'), applies_to: 'lift_wait_mean_s', read_by: [], legacy: true, note: 'read through generic.thresholds.lift_awt_residential' },
    ],
    moves: [],
    egress_origins: 'all',
    purpose_label: { desk: 'to home' },
    assumed: ['radius-1.2', 'radius-1.8', 'speed-0.9', 'speed-1.1'],
  },
};
