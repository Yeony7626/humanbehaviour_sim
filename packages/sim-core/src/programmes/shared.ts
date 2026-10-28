// Programme library, entry 4: shared (spec §11.5; owner 2026-10-22, D1–D10, step 2). Active: today's lobby,
// elevator-lobby, corridor, stair, parkade-lobby and other tag records. Skeleton (read_by []): lift peak values for
// steps 3–4 (research-residential-mixed-use.md §1). Pure data.
import type { ProgrammeEntry, Reader } from './types';
import { asm, src } from './val';

const LOADER: Reader[] = ['loader', 'sim', 'diagnosis', 'ui'];

export const SHARED: ProgrammeEntry = {
  id: 'shared',
  name: 'Shared circulation and common spaces',
  status: 'skeleton',
  who: { populations: [] },
  what_where: {
    spaces: [
      { tag: 'lobby', name: 'lobby', synonyms: [{ pattern: '^(lobby|entrance|foyer)$', legacy_index: 9 }],
        role: 'transient', access: 'public', circulation: true, bookable: false, target_type: null,
        density_m2_per_person: src(10, 'm²/person', 'T9 NECB 2020 Table A-8.4.3.3, lobby'), ceiling_m2_per_person: src(9.3, 'm²/person', 'T5 ASHRAE 62.1 Table 6-1, lobby'),
        schedule: 'C', dwell_per_visit: asm(0, 's'), exposure: 'neutral', purpose: 'other', read_by: LOADER, legacy: true },
      { tag: 'elevator-lobby', name: 'elevator lobby', synonyms: [{ pattern: '^(elevator|lift) lobby$', legacy_index: 8 }],
        role: 'transient', access: 'public', circulation: true, bookable: false, target_type: null,
        density_m2_per_person: asm(10, 'm²/person', undefined, { note: 'the NECB lobby value' }), ceiling_m2_per_person: asm(9.3, 'm²/person', 'T5', { note: 'the 62.1 lobby value' }),
        schedule: 'C', exposure: 'neutral', purpose: 'core', read_by: LOADER, legacy: true },
      { tag: 'corridor', name: 'corridor', synonyms: [{ pattern: '^(corridor|hall|hallway)$', legacy_index: 6 }],
        role: 'transient', access: 'public', circulation: true, bookable: false, target_type: null,
        density_m2_per_person: src(100, 'm²/person', 'T9 NECB 2020 Table A-8.4.3.3, corridor'),
        schedule: 'H', exposure: 'neutral', purpose: 'other', read_by: LOADER, legacy: true },
      { tag: 'stair', name: 'stair', synonyms: [{ pattern: '^(stairs?|stairwell|exit stair)( \\d+)?$', legacy_index: 7 }],
        role: 'transient', access: 'public', circulation: true, bookable: false, target_type: null,
        density_m2_per_person: asm(100, 'm²/person'), schedule: 'H', exposure: 'neutral', purpose: 'core', read_by: LOADER, legacy: true },
      { tag: 'parkade-lobby', name: 'parkade lobby', synonyms: [{ pattern: '^parkade lobby$', legacy_index: 15 }],
        role: 'transient', access: 'public', circulation: true, bookable: false, target_type: null,
        density_m2_per_person: asm(10, 'm²/person', undefined, { note: 'the NECB lobby value' }),
        schedule: 'C', exposure: 'neutral', purpose: 'other', read_by: LOADER, legacy: true },
      { tag: 'other', name: 'other (unrecognised label)', synonyms: [],
        role: 'transient', access: 'occupant', circulation: false, bookable: false, target_type: null,
        density_m2_per_person: asm(100, 'm²/person'), schedule: 'A', exposure: 'neutral', purpose: 'other', read_by: LOADER, legacy: true },
    ],
  },
  when: {
    activities: [
      { id: 'lift-peak-cibse', to: 'elevator-lobby', timing: 'window', params: { two_way_5min: asm([0.05, 0.07], 'share of population / 5 min', 'RM-23', { read: 's', note: 'CIBSE Guide D flats, as quoted' }) }, read_by: [] },
      { id: 'lift-daily-residential', to: 'elevator-lobby', timing: 'window', note: 'residential daily lift profile (A, RM-24 [s]): shape to be set in step 3; no value yet', read_by: [] },
    ],
  },
  who_may_enter: { extra_groups: {}, population_groups: {} },
  judge: {
    nouns: { anchor: 'person', anchors: 'people', place: 'space', places: 'spaces', day: 'day' },
    questions: [], benchmarks: [], moves: [], egress_origins: 'all', purpose_label: {}, assumed: ['radius-1.2', 'radius-1.8', 'speed-0.9', 'speed-1.1'],
  },
};
