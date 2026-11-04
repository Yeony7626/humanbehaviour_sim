// The built-in programme library (spec §11.5; owner 2026-10-22, D1–D10, step 2): sources, the five entries in D8 order,
// the preset records (§2.3) and the generic part (thresholds, robustness variants). Pure data; `LIBRARY_HASH` is the
// SHA-256 of its canonical JSON (§2.6), left out of config.hash, plan.hash, walkHash and the run record.
import { hashOf } from '../hash';
import type { ProgrammeLibrary, ThresholdRecord, VariantRecord, Reader } from './types';
import { asm, der, src } from './val';
import { OFFICE } from './office';
import { RESIDENTIAL } from './residential';
import { RETAIL_FOOD } from './retailFood';
import { SHARED } from './shared';
import { SERVICE } from './service';

const TH: Reader[] = ['ui', 'diagnosis'];
const th = (value: ThresholdRecord['value'], unit: string, meaning: string, source: string): ThresholdRecord => ({ value, unit, meaning, source, read_by: TH, legacy: true });

/** `ui/src/app/design/thresholds.ts` THRESHOLDS: every key, value (as a Val), unit, meaning and source verbatim. */
export const THRESHOLD_RECORDS = {
  core_far_ratio: th(asm(1.5, '× level mean'), '× level mean', 'the anchors above the 90th percentile (p90) of walk time on a level walk, on average, at least this many times the level mean to the nearest core stop → core-placement finding', 'A'),
  core_far_min_s: th(asm(20, 's'), 's', '…and that group walks at least this long (no finding on a compact plate)', 'A'),
  plate_cross: th(asm(0.5, '× longest plate side'), '× longest plate side', 'a nearest-core route longer than this "crosses the plate"', 'A'),
  plate_cross_share: th(asm(0.5, 'share of anchors'), 'share of anchors', 'more than this share of a level’s anchors cross the plate → finding', 'A'),
  lift_wait_interval: th(src(0.6, '× lift interval', 'S10 S11'), '× lift interval', 'mean lift wait above this × the dispatch interval → finding', 'spec §2.1 elevator.office wait target 0.5–0.6 × interval (S10 S11); §12 [0.50, 0.60] × interval'),
  lift_awt_residential: th(src(42, 's', 'S12'), 's', 'residential mean lift wait above this → finding', 'spec §11 Lift AWT benchmark 25–42 s (S12)'),
  delay_min_ps: th(asm(30, 'person-seconds per day'), 'person-seconds per day', 'an element (door, stair, lift stop, service point) whose queueing delay reaches this is a pinch point', 'A'),
  door_rate: th(src(2.25, 'people a second per metre of door', 'S8'), 'people a second per metre of door', 'door throughput used to size a door in the lever text', 'spec §2.1 door.rate_p_per_m_s (S8)'),
  amenity_far_ratio: th(asm(1.5, '× plate mean'), '× plate mean', 'the anchors above the 90th percentile (p90) of walk time walk, on average, at least this many times the mean to the nearest room of an amenity tag → placement finding', 'A'),
  amenity_far_min_s: th(asm(30, 's'), 's', '…and that group walks at least this long', 'A'),
  amenity_other_level: th(asm(0.5, 'share of anchors'), 'share of anchors', 'more than this share of anchors must change level to reach the nearest room of an amenity tag, and their mean walk is at least amenity_far_min_s → placement finding', 'A'),
  capacity: th(der(1.0, 'peak ÷ capacity', 'definition: peak above the room capacity (capacity from the T9 density); restriction to seated rooms A'), 'peak ÷ capacity', 'peak occupancy above the room capacity → crowding finding; only rooms with seat or desk targets (meeting, café, amenity, workspace)', 'spec §1.4 room capacity from the NECB density (brief §2b); restriction to seated rooms A (a WC or print room occupant load is not a use capacity)'),
  utilisation_max: th(der(1.0, 'desk utilisation', 'definition: above 100 % a desk is double-booked (decisions.md 2026-10-18 (r))'), 'desk utilisation', 'utilisation above 100 % means desks are double-booked — a model flag, not a design result', 'decisions.md 2026-10-18 (r)'),
  utilisation_peak: th(src(0.68, 'desk utilisation, peak hour', 'S15'), 'desk utilisation, peak hour', 'benchmark for the peak hour', 'spec §2.3 / §11 k_meas.peak 0.68 (S15)'),
  copresence: th(src(0.3, 'co-presence share', 'S37'), 'co-presence share', 'benchmark share of present people interacting (office presets only: S37 observed offices); NOT applied since 2026-10-20 — the share depends on desk pitch vs the 1.5 m radius, so it carries no finding and no verdict until validated', 'spec §11 co-presence headline, B vs 30 % (S37); withdrawn as a finding by owner decision 2026-10-20 (item 1)'),
  same_abs_s: th(asm(1, 's', 'owner decision 2026-10-20, item 2'), 's', 'a difference in seconds (walk, wait, time lost per person) smaller than this reads "≈ same"', 'owner decision 2026-10-20 (materiality band, item 2)'),
  same_rel: th(asm(0.05, 'share of the reference value', 'owner decision 2026-10-20, item 2'), 'share of the reference value', 'a difference smaller than this share of the reference (A, or the threshold for a finding) reads "≈ same"', 'owner decision 2026-10-20 (materiality band, item 2)'),
  same_pp: th(asm(0.02, 'share (percentage points ÷ 100)', 'review round 3 value'), 'share (percentage points ÷ 100)', 'a difference of two shares smaller than 2 percentage points reads "≈ same"', 'A (owner decision 2026-10-20 named 1 s or 5 %; the share rule is the review round 3 value)'),
  egress_travel_m: th(src(40, 'm', 'VBBL 3.4.2.5', { note: 'values given by the owner, 2026-10-20 item 8' }), 'm', 'travel distance from a desk to the nearest exit-stair door, building not sprinklered', 'NBC / VBBL 3.4.2.5, 40 m (owner decision 2026-10-20, item 8)'),
  egress_travel_m_sprinklered: th(src(45, 'm', 'VBBL 3.4.2.5', { note: 'values given by the owner, 2026-10-20 item 8; sprinklered assumed A' }), 'm', 'travel distance from a desk to the nearest exit-stair door, sprinklered building — the limit the verdict uses (sprinklered assumed, A)', 'NBC / VBBL 3.4.2.5, 45 m sprinklered (owner decision 2026-10-20, item 8); sprinklered assumed A'),
  cafe_seats: th(asm(1.0, 'peak people ÷ seats', 'owner decision 2026-10-20, item 4'), 'peak people ÷ seats', 'café / kitchen peak occupancy above its seat targets: more people than seats at the busiest moment', 'owner decision 2026-10-20 (item 4, scorecard row "Coffee Bar peak ÷ seats")'),
} satisfies Record<string, ThresholdRecord>;
export type ThresholdKey = keyof typeof THRESHOLD_RECORDS;

const RB: Reader[] = ['robustness', 'ui'];
const variant = (id: string, assumption: string, label: string, applies_to: VariantRecord['applies_to']): VariantRecord => ({ id, assumption, label, applies_to, read_by: RB, legacy: true });
const rvariant = (id: string, assumption: string, label: string): VariantRecord => ({ id, assumption, label, applies_to: 'residential', read_by: RB });
/** The nine robustness variants in today's order (`ui/src/ab/robustness.ts` ROBUSTNESS.variants), selected by `applies_to`. */
const ROBUSTNESS_RECORDS: VariantRecord[] = [
  variant('trips-0.7', 'trips', 'trip rates × 0.7', 'office'),
  variant('trips-1.3', 'trips', 'trip rates × 1.3', 'office'),
  variant('lunch-out-0.15', 'lunch_out', 'lunch out of the building 0.15', 'office'),
  variant('lunch-out-0.35', 'lunch_out', 'lunch out of the building 0.35', 'office'),
  variant('radius-1.2', 'radius', 'encounter radius 1.2 m', 'all'),
  variant('radius-1.8', 'radius', 'encounter radius 1.8 m', 'all'),
  variant('speed-0.9', 'speed', 'walking speed × 0.9', 'all'),
  variant('speed-1.1', 'speed', 'walking speed × 1.1', 'all'),
  variant('desk-other', 'desk', 'the other desk policy', 'office'),
  // Step 3 (owner 2026-10-22, D1–D10, step 3; §11.5 "Step-3 library changes"): six residential variants after the nine.
  rvariant('parcels-0.6', 'parcels', 'parcel pickups and couriers × 0.6'),
  rvariant('parcels-1.6', 'parcels', 'parcel pickups and couriers × 1.6'),
  rvariant('courier-day', 'courier_timing', 'courier timing day-heavy (RM-1: 09–18 90 %)'),
  rvariant('courier-evening', 'courier_timing', 'courier timing evening-heavy (RM-3: 42 / 34 / 24 %)'),
  rvariant('laundry-1.0', 'laundry', 'laundry 1.0 sessions a week'),
  rvariant('laundry-2.5', 'laundry', 'laundry 2.5 sessions a week'),
];

export const LIBRARY: ProgrammeLibrary = {
  library_version: '1.0',
  sources: [
    { id: 'S8', cite: 'Daamen & Hoogendoorn 2010, Procedia Engineering 3 (door capacity)' },
    { id: 'S10', cite: 'Designing Buildings, Lifts for office buildings' },
    { id: 'S11', cite: 'CIBSE Guide D, chapter 3' },
    { id: 'S12', cite: 'Peters Research, An alternate approach to traffic analysis for residential buildings' },
    { id: 'S15', cite: 'Workspace Consultants, desk occupation' },
    { id: 'S16', cite: 'Goldstein, Tessier, Khan 2011, Space layout in occupant behavior simulation' },
    { id: 'S20', cite: 'Tabak 2008, PhD thesis, TU Eindhoven, https://pure.tue.nl/ws/files/3363389/200910371.pdf' },
    { id: 'S37', cite: 'Sailer et al., Measuring Interaction in Workplaces' },
    { id: 'T5', cite: 'ASHRAE 62.1-2022 Addendum ab, Table 6-1' },
    { id: 'T9', cite: 'NREL / NRCan openstudio-standards NECB2020 space_types.json and NECB2015 schedules.json (NECB 2020 Table A-8.4.3.3)' },
    { id: 'T10', cite: 'City of Vancouver Energy Modelling Guidelines §2.2.1' },
    { id: 'T14', cite: 'Duarte et al. 2013, INL' },
    { id: 'T15', cite: 'Hong et al., LBNL Occupancy Simulator' },
    { id: 'T17', cite: 'Gwynne et al. 2019, bathroom dwell time' },
    // Model fixes (owner 2026-11-03; brief §2c): washroom and kitchen sources.
    { id: 'WK1', cite: 'City of Vancouver Building By-law 2019, Div. B §3.7 Health Requirements', read: 'v' },
    { id: 'WK2', cite: 'NRC 2022 public review, proposed change to NBC 2020 Div. B 3.7.2.2 (quotes the current text and Tables A–C)', read: 'v' },
    { id: 'WK4', cite: 'City of Ottawa, Calculating occupant load', read: 's' },
    { id: 'WK6', cite: 'Kose H. 2024, Current status and issues regarding the number of sanitary fixtures installed in Japan, CIB W062 Symposium', read: 'v' },
    { id: 'WK10', cite: 'WMF 1500 F brochure 09/2023', read: 'v' },
    { id: 'WK13', cite: 'Southampton SU, "Install more microwaves" submission', read: 's' },
    { id: 'VBBL', cite: 'NBC / VBBL 3.4.2.5 maximum travel distance to an exit (values given by the owner, decision 2026-10-20 item 8)' },
    { id: 'RM-1', cite: 'Ranjbari, Diehl, Dalla Chiara, Goodchild 2023, Transportation Research Record 2677(3) (residential parcel lockers)', read: 'v' },
    { id: 'RM-3', cite: 'Carson Data Team 2026, Multifamily Delivery Data Report', read: 'v' },
    { id: 'RM-5', cite: 'U.S. BLS, American Time Use Survey 2024, Table A-1', read: 'v' },
    { id: 'RM-6', cite: 'Canada Post, parcel lockers for apartments and condos', read: 's' },
    { id: 'RM-7', cite: 'Regional District of Okanagan-Similkameen 2016, best practice guide (multi-family waste)', read: 'v' },
    { id: 'RM-8', cite: 'U.S. DOE 2022, test procedures for residential clothes washers', read: 'v' },
    { id: 'RM-9', cite: 'Multi-Family Laundry Association, water conservation', read: 's' },
    { id: 'RM-10', cite: 'washer / dryer cycle times (search summary)', read: 's' },
    { id: 'RM-11', cite: 'City of Vancouver, 2024 Transportation Survey Report', read: 's' },
    { id: 'RM-12', cite: 'City of Vancouver news release 2023-05-31 (cycling)', read: 's' },
    { id: 'RM-13', cite: 'Statistics Canada, The Daily 2025-06-17, Time Use Survey 2022', read: 's' },
    { id: 'RM-14', cite: 'Placer.ai, The State of Grocery (Q1 2025)', read: 's' },
    { id: 'RM-15', cite: 'Placer.ai 2025-01-21, Coffee Fix: Starbucks and Dunkin’ in 2024', read: 'v' },
    { id: 'RM-16', cite: 'JLL, A coffee comeback', read: 's' },
    { id: 'RM-18', cite: 'NPD Group (CREST), solo diners', read: 's' },
    { id: 'RM-19', cite: 'NAICS 722515 establishment / employment counts', read: 's' },
    { id: 'RM-20', cite: 'Freight TAILS (URBACT), Cross River Partnership 2018', read: 's' },
    { id: 'RM-21', cite: 'Chalmers, Modeling urban freight generation', read: 's' },
    { id: 'RM-22', cite: 'City of Vancouver, private waste hauler collection hours', read: 's' },
    { id: 'RM-23', cite: 'CIBSE Guide D, flats 5–7 % / 5 min, as quoted by Peters Research', read: 's' },
    { id: 'RM-24', cite: 'Siikonen 2013, Traffic patterns in hotels and residential buildings', read: 's' },
  ],
  entries: [OFFICE, RESIDENTIAL, RETAIL_FOOD, SHARED, SERVICE],
  presets: {
    office: { entries: ['office'], profiles_from: 'office', elevator: 'office', read_by: ['config', 'ui'], legacy: true },
    residential: { entries: ['residential'], profiles_from: 'residential', elevator: 'residential', read_by: ['config', 'ui'], legacy: true },
    'mixed-use': {
      entries: ['office', 'residential'], profiles_from: 'office+unit-invited', elevator: 'office',
      entrance_share: { street: asm(0.6, 'share'), 'parkade-elevator': asm(0.3, 'share'), loading: asm(0.1, 'share') },
      read_by: ['config', 'sim', 'ui'], legacy: true,
    },
  },
  generic: { thresholds: THRESHOLD_RECORDS, robustness: ROBUSTNESS_RECORDS },
};

/** SHA-256 of the canonical JSON of the built-in library (§2.6 "Library hash"). */
export const LIBRARY_HASH: string = hashOf(LIBRARY);
