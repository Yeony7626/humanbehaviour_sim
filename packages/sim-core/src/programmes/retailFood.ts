// Programme library, entry 3: retail / food (spec §11.5; owner 2026-10-22, D1–D10, step 2). Active from the whole-building
// amendment (spec §11.8 W5, owner 2026-11-03 / 2026-11-04): the shop and café values of research-residential-mixed-use.md §1
// keep their values and provenance and are read by `config` (the stated-only run-config block `public`) and `sim` (the public
// population, population/public.ts). The "public café" space keeps tag null (step-2 tag "other"): no synonym is activated, so
// no label changes meaning; a public café is a `cafe-kitchen` room with stated access "public". Pure data.
import type { ProgrammeEntry } from './types';
import { asm, der, src } from './val';

/** Numbered-suffix allowance ("Retail 1", "CRU-2"): skeleton patterns only until steps 3–4 (§11.5, A). */
const N = '([ -]?\\d+[A-Z]?)?';

export const RETAIL_FOOD: ProgrammeEntry = {
  id: 'retail-food',
  name: 'Retail / food',
  status: 'active',
  who: {
    populations: [
      { id: 'customer', role: 'customer', from: 'street', anchor_tags: ['retail'], read_by: ['sim'] },
      { id: 'shop-staff', role: 'staff', from: 'street', anchor_tags: ['retail'], read_by: ['sim'] },
    ],
  },
  what_where: {
    spaces: [
      { tag: 'retail', name: 'shop / retail unit', synonyms: [{ pattern: '^(retail|shop|store)$', legacy_index: 14 }],
        role: 'transient', access: 'public', circulation: false, bookable: false, target_type: 'counter',
        density_m2_per_person: src(30, 'm²/person', 'T9 NECB 2020 Table A-8.4.3.3, retail'),
        schedule: 'C', exposure: 'wanted', purpose: 'other', read_by: ['loader', 'sim', 'diagnosis', 'ui'], legacy: true },
      { tag: null, step2_tag: 'other', name: 'public café', synonyms: [{ pattern: `^(caf[eé]|coffee shop|restaurant)${N}$` }],
        role: 'transient', access: 'public', circulation: false, bookable: false, target_type: 'seat',
        density_m2_per_person: asm(10, 'm²/person', undefined, { note: 'NECB dining value, transfer A' }), schedule: 'B', exposure: 'wanted', read_by: ['config'] },
    ],
  },
  when: {
    activities: [
      { id: 'shop-occupancy', to: 'retail', timing: 'window',
        params: { density_m2_per_person: der(30, 'm²/person', 'T9 NECB retail 30 m²/p × schedule C × A k'), k: asm(0.5, 'share') }, read_by: ['config', 'sim'] },
      { id: 'shop-dwell', to: 'retail', timing: 'visit', params: { dwell_s: asm(600, 's') }, read_by: ['config', 'sim'] },
      { id: 'grocery-dwell', to: 'retail', timing: 'visit', params: { dwell_s: asm(1416, 's', 'RM-14', { read: 's', note: '23.6 min per trip' }) }, read_by: [] },
      { id: 'cafe-takeaway', to: 'public café', timing: 'visit',
        params: {
          takeaway_share: der(0.65, 'share', 'RM-15 [v] visit length split; RM-16 [s]'),
          dwell_takeaway_s: asm(240, 's'), dwell_dine_in_s: der(1500, 's', 'RM-15 [v] median visit length (A rounding)'),
        }, read_by: ['config', 'sim'] },
      { id: 'cafe-arrivals', to: 'public café', timing: 'window', per_m2_h: der(0.3, 'arrivals/m²/h at peak', 'T9 dining density × A turnover k'), read_by: ['config', 'sim'] },
      { id: 'cafe-staff', to: 'public café', timing: 'window', params: { staff: asm(3, 'people', 'RM-19', { read: 's' }) }, read_by: ['config', 'sim'] },
      { id: 'shop-staff', to: 'retail', timing: 'window', params: { m2_per_staff: asm(75, 'm²/staff') }, read_by: ['config', 'sim'] },
      { id: 'group-size', to: 'public café', timing: 'visit', params: { mean: asm(2.4, 'people/group', 'RM-18', { read: 's' }) }, read_by: [] },
    ],
  },
  who_may_enter: { extra_groups: {}, population_groups: {} },
  judge: {
    nouns: { anchor: 'shop', anchors: 'shops', place: 'shop', places: 'shops', day: 'trading day' },
    questions: [], benchmarks: [], moves: [], egress_origins: 'all', purpose_label: {}, assumed: [],
  },
};
