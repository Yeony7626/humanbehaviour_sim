// Programme library, entry 1: office (spec §11.5; owner 2026-10-22, D1–D10, step 2). Today's values exactly: the §1.4
// tag defaults of the seven office tags, the §2.1 programme values, today's profiles, the diagnosis-only rates and the
// card wording of ui/src/app/diagnosis/derive.ts and ui/src/app/design/model.ts. Pure data.
import type { ActivityRecord, MoveRecord, ProgrammeEntry, Reader, SpaceRecord } from './types';
import { asm, der, src } from './val';
import { OFFICE_KITS } from './kits';

const LOADER: Reader[] = ['loader', 'sim', 'diagnosis', 'ui'];
const CFG: Reader[] = ['config', 'sim'];

const spaces: SpaceRecord[] = [
  { tag: 'open-plan', name: 'open-plan workspace', synonyms: [{ pattern: '^(open ?plan|open office|workstations?|office)$', legacy_index: 0 }],
    role: 'anchor', access: 'occupant', circulation: false, bookable: false, target_type: 'desk',
    density_m2_per_person: src(20, 'm²/person', 'T9 NECB 2020 Table A-8.4.3.3, office'), ceiling_m2_per_person: src(18.6, 'm²/person', 'T5 ASHRAE 62.1 Table 6-1, office'),
    schedule: 'A', exposure: 'sensitive', purpose: 'desk', read_by: LOADER, legacy: true },
  { tag: 'cellular', name: 'private office', synonyms: [{ pattern: '^(private office|cellular|enclosed office)( \\d+)?$', legacy_index: 1 }],
    role: 'anchor', access: 'occupant', circulation: false, bookable: false, target_type: 'desk',
    density_m2_per_person: src(20, 'm²/person', 'T9 NECB 2020 Table A-8.4.3.3, office'), ceiling_m2_per_person: src(18.6, 'm²/person', 'T5 ASHRAE 62.1 Table 6-1, office'),
    schedule: 'A', exposure: 'sensitive', purpose: 'desk', enclosed: true, read_by: LOADER, legacy: true },
  { tag: 'meeting', name: 'meeting room', synonyms: [{ pattern: '^(meeting|meeting room|conference|conference room|boardroom)( \\d+)?$', legacy_index: 2 }],
    role: 'transient', access: 'occupant', circulation: false, bookable: true, target_type: 'seat',
    density_m2_per_person: src(5, 'm²/person', 'T9 NECB 2020 Table A-8.4.3.3, meeting'), ceiling_m2_per_person: src(1.9, 'm²/person', 'T5 ASHRAE 62.1 Table 6-1, conference / meeting'),
    schedule: 'C', dwell_per_visit: src(3600, 's', 'T15 meeting 60 min modal'), exposure: 'neutral', purpose: 'meeting', enclosed: true, read_by: LOADER, legacy: true },
  { tag: 'cafe-kitchen', name: 'café / kitchen', synonyms: [{ pattern: '^(caf[eé]|kitchen|kitchenette|break ?room|pantry|lounge)$', legacy_index: 3 }],
    role: 'transient', access: 'occupant', circulation: false, bookable: false, target_type: 'seat',
    density_m2_per_person: src(10, 'm²/person', 'T9 NECB 2020 Table A-8.4.3.3, lounge / dining'), ceiling_m2_per_person: src(3.7, 'm²/person', 'T5 ASHRAE 62.1 Table 6-1, break room'),
    schedule: 'B', dwell_per_visit: src(166, 's', 'S20 Table 9.6 p. 123 (one drink visit 2:46 ± 2:24)'), exposure: 'neutral', purpose: 'cafe', read_by: LOADER, legacy: true },
  { tag: 'print-aux', name: 'print / copy', synonyms: [{ pattern: '^(print|copy|print ?room|copy ?room|aux)$', legacy_index: 4 }],
    role: 'transient', access: 'occupant', circulation: false, bookable: false, target_type: 'equipment',
    density_m2_per_person: src(100, 'm²/person', 'T9 NECB 2020 Table A-8.4.3.3, print'), ceiling_m2_per_person: asm(10, 'm²/person', undefined, { note: 'no 62.1 row; one station per 5–10 m²' }),
    schedule: 'A', dwell_per_visit: src(60, 's', "S20 p. 201 (Tabak's configured value)"), exposure: 'neutral', purpose: 'other', read_by: LOADER, legacy: true },
  { tag: 'wc', name: 'WC', synonyms: [{ pattern: '^(wc|washrooms?|toilets?|restrooms?|bathrooms?)$', legacy_index: 5 }],
    role: 'transient', access: 'occupant', circulation: false, bookable: false, target_type: 'equipment',
    density_m2_per_person: src(30, 'm²/person', 'T9 NECB 2020 Table A-8.4.3.3, washroom'), ceiling_m2_per_person: asm(5, 'm²/person', undefined, { note: 'no 62.1 row; one fixture per 5–10 m²' }),
    schedule: 'A', dwell_per_visit: src(155, 's', 'T17 Gwynne et al. 2019, mean use without queue', { note: 'female × 1.22' }), exposure: 'sensitive', purpose: 'wc', enclosed: true, read_by: LOADER, legacy: true },
  { tag: 'reception', name: 'reception', synonyms: [{ pattern: '^reception$', legacy_index: 10 }],
    role: 'transient', access: 'public', circulation: false, bookable: false, target_type: 'counter',
    density_m2_per_person: asm(10, 'm²/person', undefined, { note: 'the lobby value' }), ceiling_m2_per_person: src(3.1, 'm²/person', 'T5 ASHRAE 62.1 Table 6-1, reception'),
    schedule: 'C', dwell_per_visit: asm(90, 's'), exposure: 'neutral', purpose: 'other', read_by: LOADER, legacy: true },
];

/** Card moves (derive.ts texts verbatim; `{x}` is filled by the card). */
const DIAG: Reader[] = ['diagnosis'];
const mv = (id: string, problem_kind: string, text: string, effect: string, template: string, extra: Partial<MoveRecord> = {}): MoveRecord =>
  ({ id, problem_kind, text, effect, template, ...extra, read_by: DIAG, legacy: true });
const moves: MoveRecord[] = [
  mv('egress-add-stair', 'egress', 'Add an exit stair near {side}', 'brings the {noun} under {limit} m (estimated)', 'new-plan'),
  mv('egress-move-core', 'egress', 'Move the core toward {side}', 'shortens every route on that side (estimated)', 'new-plan'),
  mv('core-no-change', 'core', 'No change needed at this density', 'a comfort cost only; revisit if {zone} gains {noun}', 'none'),
  mv('core-add-stair', 'core', 'Add a stair nearer {side}', 'brings these {noun} to about the floor average (estimated)', 'new-plan'),
  mv('core-shallower', 'core', 'Make the plate shallower on that side', 'shorter routes to the core (estimated)', 'new-plan'),
  mv('amenity-meeting-add', 'amenity', 'Turn part of {zone} into 4–6 seat {label}s', 'brings most shaded {noun} back to about {s} s; costs some {noun} (estimated)', 'add-room',
    { add_room: { tag: 'meeting', key: 'meet', label: 'Meeting Room' }, params: { w: asm(3.6, 'm'), d: asm(3.0, 'm'), capacity: asm(6, 'seats') } }),
  // "Largest" by capacity, with no minimum-size filter (owner 2026-10-29, answer 6: `min_seats` retired).
  mv('amenity-meeting-split', 'amenity', 'Split the largest {label} and move half toward {side}', 'same seats, shorter average walk (estimated)', 'split-space'),
  mv('amenity-cafe-add', 'amenity', 'Add a second coffee point near {side}', 'the shaded {noun} walk about the floor average (estimated)', 'add-room',
    { add_room: { tag: 'cafe-kitchen', key: 'coffee', label: 'Kitchenette' }, params: { w: asm(2.4, 'm'), d: asm(3.0, 'm'), capacity: asm(4, 'seats') } }),
  mv('amenity-wc-add', 'amenity', 'Add a {label} near {side}', 'the {n} {noun} drop to about the floor average (estimated)', 'add-room',
    { add_room: { tag: 'wc', key: 'wc', label: 'WC' }, params: { w: asm(1.8, 'm'), d: asm(2.2, 'm'), capacity: asm(1, 'people') } }),
  mv('amenity-other-add', 'amenity', 'Add a {label} near {side}', 'the {n} {noun} drop to about the floor average (estimated)', 'add-amenity'),
  mv('cafe-grow', 'cafe', 'Grow the {name} to about {n} seats', '+{add} seats, ≈ +{m2} m² at the drawn {m2seat} m² per seat; peak ≈ seats (estimated)', 'grow-room'),
  mv('cafe-second', 'cafe', 'Add a second coffee point near {side}', 'splits the peak across two rooms; the far {noun} walk less (estimated)', 'add-room'),
  mv('cafe-walkway', 'cafe', 'Keep a clear 1.5–1.8 m walkway past the counter', 'cuts the stop-and-wait time, not the seat shortfall (estimated)', 'clear-walkway', { params: { width: asm(1.6, 'm') } }),
  mv('cafe-path', 'cafe', 'Keep a clear 1.5–1.8 m path from the door past the counter', 'cuts the stop-and-wait time (estimated)', 'clear-walkway', { params: { width: asm(1.6, 'm') } }),
  mv('held-screen', 'held', 'Screen the seated people from the walkway with 1.5 m screens', 'separates through-traffic from the desks; What-if shows who stays in view and, once simulated, the walk (estimated)', 'element',
    { params: { length: asm(3.2, 'm', undefined, { note: 'preloaded screen length along the room’s long axis' }) } }),
  mv('held-walkway', 'held', 'Keep a clear 1.5–1.8 m walkway through the room', 'through-traffic stops clashing with seated people (estimated)', 'clear-walkway', { params: { width: asm(1.6, 'm') } }),
  mv('held-corridor', 'held', 'Or add a corridor in front of the rooms that open onto it', 'removes the crossing; costs floor area (estimated)', 'new-plan'),
  mv('queue-door', 'queue', 'Widen the door{to}, or add a second opening', 'the queue clears faster (estimated)', 'widen-door', { params: { by: asm(0.3, 'm') } }),
  mv('queue-stair', 'queue', 'Widen the stair or add a second one', 'shorter waits at the stair (estimated)', 'new-plan'),
  mv('queue-service', 'queue', 'Add a second service point', 'halves the queue at the busiest time (estimated)', 'add-service-point'),
  mv('rooms-touchdown', 'rooms', 'Add 2–3 touch-down places next to each room', 'the peak fits the places (estimated)', 'add-places', { params: { N: asm(3, 'places') } }),
  mv('rooms-merge', 'rooms', 'Merge two of the small rooms into one', 'one larger room absorbs the peak (estimated)', 'merge-rooms'),
  mv('rooms-enlarge', 'rooms', 'Enlarge the room', 'one larger room absorbs the peak (estimated)', 'grow-room'),
];

const activities: ActivityRecord[] = [
  // §2.1 intermediate.* (S20). The first activity to "wc" is the wc trip rate (the library-invalid fixtures patch it).
  { id: 'wc', to: 'wc', label: 'intermediate.per_day wc', timing: 'constant-rate',
    per_day: src(2.8, 'visits/person/day', 'S20 Table 9.5 p. 122', { note: 'sd 1.14; Dutch office workers c. 2006–08, transfer to Vancouver A' }),
    min_gap_s: asm(3600, 's', 'S20 pp. 58, 81, 201', { note: 'mindistance read as minutes (A)' }),
    // Washroom use (owner 2026-11-03, model fixes §2, §9.1 C5): parameters.wc defaults (stated-only overrides).
    params: {
      women_share: src(0.5, 'share', 'WK1 WK2', { read: 'v', note: 'VBBL 2019 / NBC 3.7.2.2.(1): equal division when unknown' }),
      women_factor: src(1.22, '× dwell_per_visit.wc', 'T17', { note: "a women's-use visit = 155 s × 1.22 (the base reading A)" }),
      urinal_share: asm(0.57, "share of men's-use visits", 'WK6', { note: 'D: 0.800 ÷ (0.600 + 0.800), SHASE-S206 office arrival rates; tentative mapping' }),
      urinal_s: asm(45, 's', 'WK6', { note: 'SHASE-S206 urinal occupancy, tentative mapping' }),
    },
    read_by: ['sim', 'config', 'diagnosis'], legacy: true },
  { id: 'cafe-kitchen', to: 'cafe-kitchen', label: 'intermediate.per_day cafe-kitchen + intermediate.cafe_urge', timing: 'urge',
    per_day: src(3.8, 'visits/person/day', 'S20 Table 9.6 p. 123', { note: 'drink trips only, sd 1.37' }),
    params: { first_mean_s: asm(3600, 's', 'S20 pp. 51–57, 135', { note: 'shape A (decisions.md)' }), gamma_shape: asm(3, '1', 'S20 pp. 51–57, 135', { note: 'shape A (decisions.md)' }) },
    read_by: ['sim', 'config', 'diagnosis'], legacy: true },
  { id: 'print-aux', to: 'print-aux', label: 'intermediate.per_day print-aux', timing: 'constant-rate',
    per_day: asm(1.5, 'visits/person/day', 'S20 p. 122', { note: "Tabak's 3.96 judged dated for a 2020s office" }),
    min_gap_s: asm(300, 's', 'S20 pp. 58, 81, 201', { note: 'mindistance read as minutes (A)' }), read_by: ['sim', 'config', 'diagnosis'], legacy: true },
  { id: 'lunch', to: 'cafe-kitchen', label: 'lunch', timing: 'lunch',
    params: {
      p: src(0.9, 'share/day', 'S20 Table 9.7 p. 126', { note: '90.5 %' }),
      start_mean_s: asm(44100, 's (clock)', undefined, { note: '12:15' }), start_sd_s: asm(1500, 's'), start_clip_s: asm([41400, 48600], 's (clock)', undefined, { note: '11:30–13:30' }),
      duration_mean_s: src(1680, 's', 'S20 Table 9.6 p. 123', { note: '27:42 ± 10:04' }), duration_sd_s: src(600, 's', 'S20 Table 9.6 p. 123'),
      duration_clip_s: asm([480, 2880], 's', undefined, { note: 'truncation ± 2 sd' }),
      location_desk: asm(0.45, 'share'), location_cafe_kitchen: asm(0.3, 'share'), location_out: asm(0.25, 'share', undefined, { note: 'bounded by Dalhousie 2017 and OfficeTeam 2018 press surveys' }),
    }, read_by: ['sim', 'config', 'diagnosis', 'robustness'], legacy: true },
  // Kitchen appliances (owner 2026-11-03, model fixes §2, §9.1 C5): parameters.kitchen defaults (stated-only overrides).
  { id: 'kitchen', to: 'cafe-kitchen', label: 'kitchen (drink and microwave fixtures)', timing: 'window',
    params: {
      drink_s: asm(30, 's', 'WK10', { note: 'machine cycle ≥ 16 s per cup plus cup handling; no occupancy source' }),
      heat_share: asm(0.5, 'share of café lunchers', undefined, { note: 'brief §2c K2: no source' }),
      heat_s: asm(150, 's', 'WK13', { note: '≈ 2.5 min per person (informal)' }),
    }, read_by: CFG, legacy: true }, // legacy: read by the sim like every other office record (A; the office entry stays valid without its status)
  { id: 'meetings', to: 'meeting', label: 'meeting', timing: 'meeting',
    params: { duration_s: src(3600, 's', 'S16'), size: src([3, 7], 'people', 'S16'), random_window: src([32400, 41400], 's (clock)', 'S16', { note: '09:00–11:30' }), fixed_s: src(50400, 's (clock)', 'S16', { note: '14:00' }) },
    read_by: CFG, legacy: true },
  { id: 'visitor-wait', to: 'lobby', label: 'visitor.wait_s', timing: 'visit', params: { wait_s: asm([120, 300], 's', undefined, { note: 'no source found' }) }, read_by: CFG, legacy: true },
  { id: 'hybrid', to: 'open-plan', label: 'hybrid', timing: 'window',
    params: {
      k_meas_default: der(0.34, 'share', 'Kastle 2025–26 badge data, CBRE 2023, Spacewell 2026 (US vendor data; transfer to Vancouver A)'),
      k_meas_peak: der(0.6, 'share', 'Kastle 2025–26 badge data, CBRE 2023, Spacewell 2026 (US vendor data; transfer to Vancouver A)'),
      day_mon: asm(0.95, '× attendance'), day_tue: der(1.18, '× attendance', 'Kastle 2025 badge first entries, ratio to the weekly mean'),
      day_wed: der(1.15, '× attendance', 'Kastle 2025 badge first entries, ratio to the weekly mean'), day_thu: asm(1.05, '× attendance'),
      day_fri: der(0.63, '× attendance', 'Kastle 2025 badge first entries, ratio to the weekly mean'),
    }, read_by: CFG, legacy: true },
  { id: 'desk', to: 'open-plan', label: 'desk.hot_desk_score + occupancy.desk_policy', timing: 'window', setting: 'assigned',
    params: { w_window: asm(1.0, 'weight'), w_quiet: asm(0.5, 'weight'), noise_scale: asm(0.25, 'Gumbel scale') }, read_by: CFG, legacy: true },
  { id: 'k_meas', to: 'open-plan', label: 'occupancy.k_meas', timing: 'window',
    params: { default: src(0.41, 'share', 'S15 desk occupation, average'), peak: src(0.68, 'share', 'S15 desk occupation, peak') }, read_by: CFG, legacy: true },
  { id: 'office_reshape', to: 'open-plan', label: 'occupancy.office_reshape', timing: 'window',
    params: { peak_hours: src([14, 16], 'h', 'T14 Duarte et al. 2013', { note: 'not built in v1' }), mon: src(1.05, '× attendance', 'T14 Duarte et al. 2013'), fri: src(0.85, '× attendance', 'T14 Duarte et al. 2013') },
    read_by: CFG, legacy: true },
  { id: 'elevator', to: 'elevator-lobby', label: 'elevator.office', timing: 'window',
    params: {
      interval_s: der(25, 's', 'midpoint of the 20–30 s office interval (S10)'), wait_fraction: src([0.5, 0.6], '× interval', 'S10 S11'),
      up_peak_5min: src(0.07, 'share of population / 5 min', 'S10'), lunch_5min: src([0.03, 0.05], 'share of population / 5 min each way', 'S10 S11'),
    }, read_by: ['config', 'sim', 'ui'], legacy: true },
  // Meeting rate (owner 2026-11-03, model fixes §9.1 C1, Q1): the ranking's assumption is now also the generator's
  // `meeting.per_person_day` default (§2); id, value and provenance unchanged, read_by gains sim and config.
  { id: 'meeting_visits_per_day', to: 'meeting', label: 'meeting-room visits a day (ranking)', timing: 'constant-rate',
    per_day: asm(1, 'visits/person/day', undefined, { note: 'the generator books meetings per floor (S16); one visit a day per person is the ranking assumption' }), read_by: ['diagnosis', 'sim', 'config'], legacy: true },
  // Diagnosis-only rates (§11.5): the ranking's walks, read by nothing in the sim.
  { id: 'other_visits_per_day', to: 'other', label: 'visits a day to an amenity kind without a rate (ranking)', timing: 'constant-rate',
    per_day: asm(1, 'visits/person/day'), read_by: DIAG, legacy: true },
  { id: 'core_walks_base', to: 'stair', label: 'walks a day through a stair or lift: arrive and leave (ranking)', timing: 'window',
    per_day: der(2, 'walks/person/day', 'arrive + leave: one walk through a stair or lift each way (D)'),
    params: { lunch_out_walks: der(2, 'walks/lunch out', 'out of the building and back: one walk through a stair or lift each way (D)') }, read_by: DIAG, legacy: true },
];

export const OFFICE: ProgrammeEntry = {
  id: 'office',
  name: 'Office',
  status: 'active',
  who: {
    populations: [
      { id: 'occupant', role: 'occupant', from: 'anchor', anchor_tags: ['open-plan', 'cellular'], read_by: CFG, legacy: true,
        profile: { role: 'occupant', share: asm(0.9, 'share'), mobility: { impaired_share: asm(0, 'share') }, speed_class: 'mixed',
          presence: { own: src(0.85, 'share', 'S16 researcher', { note: 'DOE research-office transfer A' }), other: src(0.01, 'share', 'S16 researcher'), aux: src(0.02, 'share', 'S16 researcher'), out: src(0.02, 'share', 'S16 researcher') },
          access: 'occupant', host_required: false } },
      { id: 'visitor', role: 'visitor', from: 'reception', anchor_tags: [], read_by: CFG, legacy: true,
        profile: { role: 'visitor', share: asm(0.08, 'share'), mobility: { impaired_share: asm(0, 'share') }, speed_class: 'mixed',
          presence: { own: asm(0, 'share'), other: asm(0, 'share'), aux: asm(0, 'share'), out: asm(1, 'share') }, access: 'public', host_required: true } },
      { id: 'staff', role: 'staff', from: 'street', anchor_tags: [], read_by: CFG, legacy: true,
        profile: { role: 'staff', share: asm(0.02, 'share'), mobility: { impaired_share: asm(0, 'share') }, speed_class: 'mixed',
          presence: { own: asm(0.5, 'share'), other: asm(0.3, 'share'), aux: asm(0.1, 'share'), out: asm(0.1, 'share') }, access: 'staff', host_required: false } },
    ],
  },
  what_where: { spaces },
  when: { activities },
  who_may_enter: { extra_groups: {}, population_groups: { occupant: [], visitor: [], staff: [] } },
  kits: OFFICE_KITS,
  judge: {
    nouns: { anchor: 'desk', anchors: 'desks', place: 'place', places: 'places', day: 'working day' },
    questions: [
      { id: '1', text: 'Core & vertical placement', ask: 'How far is every desk from a stair or lift, and how long do people wait?', lever: 'move the core, change plate depth or shape, add a second stair' },
      { id: '2', text: 'Circulation sizing', ask: 'Where do people lose time queueing, and how much?', lever: 'widen the door, corridor or stair, reroute, add an opening' },
      { id: '3', text: 'Amenity & programme placement', ask: 'How far is each amenity from the desks, and is it crowded?', lever: 'relocate, resize, duplicate or re-mix programme' },
      { id: '4', text: 'Collaboration potential', ask: 'Where do people meet by chance or work side by side?', lever: 'shape shared spaces, overlap circulation with amenities' },
    ],
    // Mirrors of generic.thresholds (the UI reads those); listed here as the office's benchmarks (§11.5).
    benchmarks: [
      { key: 'utilisation_peak', value: src(0.68, 'desk utilisation, peak hour', 'S15'), applies_to: 'utilisation_peak', read_by: [], legacy: true, note: 'read through generic.thresholds.utilisation_peak' },
      { key: 'copresence', value: src(0.3, 'co-presence share', 'S37'), applies_to: 'copresence', read_by: [], legacy: true, note: 'withdrawn as a finding (owner 2026-10-20, item 1)' },
      { key: 'lift_wait_interval', value: src(0.6, '× lift interval', 'S10 S11'), applies_to: 'lift_wait_mean_s', read_by: [], legacy: true, note: 'read through generic.thresholds.lift_wait_interval' },
      { key: 'cafe_seats', value: asm(1.0, 'peak people ÷ seats', 'owner decision 2026-10-20, item 4'), applies_to: 'cafe_peak_per_seat', read_by: [], legacy: true, note: 'read through generic.thresholds.cafe_seats' },
    ],
    moves,
    // Step 3 (§11.5.1): exactly today's kinds (cafe, rooms → overfull; amenity, core → far; held, queue → pinch; egress).
    problems: ['overfull', 'far', 'pinch', 'egress'],
    egress_origins: ['desk'],
    purpose_label: {
      none: '—', desk: 'to desk', cafe: 'to café / kitchen', wc: 'to WC', meeting: 'to meeting',
      core: 'core: lift / stair (level change)', out: 'out of building / lunch', visitor: 'visitor (or host collecting one)', other: 'other (print, amenity, chat …)',
    },
    assumed: ['trips-0.7', 'trips-1.3', 'lunch-out-0.15', 'lunch-out-0.35', 'radius-1.2', 'radius-1.8', 'speed-0.9', 'speed-1.1', 'desk-other'],
  },
};
