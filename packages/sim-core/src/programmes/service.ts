// Programme library, entry 5: service (spec §11.5; owner 2026-10-22, D1–D10, step 2). Active: today's loading tag
// record. Skeleton (read_by []): deliveries, collection and move-in values, and the "staff / management office" space
// (step-2 tag "other"). Pure data.
import type { ProgrammeEntry } from './types';
import { asm, src } from './val';

/** Numbered-suffix allowance: skeleton patterns only until steps 3–4 (§11.5, A). */
const N = '([ -]?\\d+[A-Z]?)?';

export const SERVICE: ProgrammeEntry = {
  id: 'service',
  name: 'Service',
  status: 'skeleton',
  who: { populations: [{ id: 'delivery-driver', role: 'courier', from: 'lane', anchor_tags: ['loading'], read_by: [] }] },
  what_where: {
    spaces: [
      { tag: 'loading', name: 'loading bay', synonyms: [{ pattern: '^(loading|loading bay|loading dock)$', legacy_index: 16 }],
        role: 'transient', access: 'staff', circulation: false, bookable: false, target_type: 'equipment',
        density_m2_per_person: asm(100, 'm²/person'), schedule: 'C', exposure: 'neutral', purpose: 'other',
        read_by: ['loader', 'sim', 'diagnosis', 'ui'], legacy: true },
      { tag: null, step2_tag: 'other', name: 'staff / management office', synonyms: [{ pattern: `^(office|staff office|management office|building office)${N}$` }],
        role: 'transient', access: 'staff', circulation: false, bookable: false, target_type: 'desk',
        density_m2_per_person: asm(20, 'm²/person', undefined, { note: 'NECB office value, transfer A' }), schedule: 'A', exposure: 'neutral', read_by: [] },
    ],
  },
  when: {
    activities: [
      { id: 'deliveries-shop', to: 'loading', timing: 'constant-rate', per_day: asm(1.5, 'deliveries/shop/day', 'RM-20', { read: 's' }), read_by: [] },
      { id: 'deliveries-restaurant', to: 'loading', timing: 'constant-rate', per_day: asm(1, 'deliveries/restaurant/day', 'RM-21', { read: 's' }), read_by: [] },
      { id: 'garbage-collection', to: 'loading', timing: 'window', params: { per_week: src([0.5, 1], 'collections/week', 'RM-7', { read: 'v', note: 'weekly / bi-weekly convention' }) }, read_by: [] },
      { id: 'collection-hours', to: 'loading', timing: 'window', note: 'Vancouver private-hauler collection hours (A, RM-22 [s]): window to be set in step 3; no value yet', read_by: [] },
      { id: 'staging', to: 'loading', timing: 'visit', params: { dwell_s: asm(900, 's') }, read_by: [] },
      { id: 'move-in-out', to: 'loading', timing: 'visit', params: { per_unit_year: asm(0.5, 'moves/unit/year') }, read_by: [] },
    ],
  },
  who_may_enter: { extra_groups: {}, population_groups: {} },
  judge: {
    nouns: { anchor: 'bay', anchors: 'bays', place: 'bay', places: 'bays', day: 'day' },
    questions: [], benchmarks: [], moves: [], egress_origins: 'all', purpose_label: {}, assumed: [],
  },
};
