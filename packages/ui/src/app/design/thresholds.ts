// Every threshold that turns a number into a finding, with its source: a spec band (§2.1 / §11 / §12 / §1.4) or **A**
// (coding-agent assumption, P6 rework, listed in the hand-over for the owner). The findings panel imports this table and
// shows the source with each finding; nothing else in the UI may hard-code a finding threshold.
import type { Plan, RunConfig } from '@behavior-sim/sim-core';

export interface Threshold { value: number; unit: string; meaning: string; source: string }

export const THRESHOLDS = {
  core_far_ratio: { value: 1.5, unit: '× level mean', meaning: 'the anchors above the 90th percentile (p90) of walk time on a level walk, on average, at least this many times the level mean to the nearest core stop → core-placement finding', source: 'A' },
  core_far_min_s: { value: 20, unit: 's', meaning: '…and that group walks at least this long (no finding on a compact plate)', source: 'A' },
  plate_cross: { value: 0.5, unit: '× longest plate side', meaning: 'a nearest-core route longer than this "crosses the plate"', source: 'A' },
  plate_cross_share: { value: 0.5, unit: 'share of anchors', meaning: 'more than this share of a level’s anchors cross the plate → finding', source: 'A' },
  lift_wait_interval: { value: 0.6, unit: '× lift interval', meaning: 'mean lift wait above this × the dispatch interval → finding', source: 'spec §2.1 elevator.office wait target 0.5–0.6 × interval (S10 S11); §12 [0.50, 0.60] × interval' },
  lift_awt_residential: { value: 42, unit: 's', meaning: 'residential mean lift wait above this → finding', source: 'spec §11 Lift AWT benchmark 25–42 s (S12)' },
  delay_min_ps: { value: 30, unit: 'person-seconds per day', meaning: 'an element (door, stair, lift stop, service point) whose queueing delay reaches this is a pinch point', source: 'A' },
  door_rate: { value: 2.25, unit: 'people a second per metre of door', meaning: 'door throughput used to size a door in the lever text', source: 'spec §2.1 door.rate_p_per_m_s (S8)' },
  amenity_far_ratio: { value: 1.5, unit: '× plate mean', meaning: 'the anchors above the 90th percentile (p90) of walk time walk, on average, at least this many times the mean to the nearest room of an amenity tag → placement finding', source: 'A' },
  amenity_far_min_s: { value: 30, unit: 's', meaning: '…and that group walks at least this long', source: 'A' },
  amenity_other_level: { value: 0.5, unit: 'share of anchors', meaning: 'more than this share of anchors must change level to reach the nearest room of an amenity tag, and their mean walk is at least amenity_far_min_s → placement finding', source: 'A' },
  capacity: { value: 1.0, unit: 'peak ÷ capacity', meaning: 'peak occupancy above the room capacity → crowding finding; only rooms with seat or desk targets (meeting, café, amenity, workspace)', source: 'spec §1.4 room capacity from the NECB density (brief §2b); restriction to seated rooms A (a WC or print room occupant load is not a use capacity)' },
  utilisation_max: { value: 1.0, unit: 'desk utilisation', meaning: 'utilisation above 100 % means desks are double-booked — a model flag, not a design result', source: 'decisions.md 2026-10-18 (r)' },
  utilisation_peak: { value: 0.68, unit: 'desk utilisation, peak hour', meaning: 'benchmark for the peak hour', source: 'spec §2.3 / §11 k_meas.peak 0.68 (S15)' },
  copresence: { value: 0.30, unit: 'co-presence share', meaning: 'benchmark share of present people interacting (office presets only: S37 observed offices); NOT applied since 2026-10-20 — the share depends on desk pitch vs the 1.5 m radius, so it carries no finding and no verdict until validated', source: 'spec §11 co-presence headline, B vs 30 % (S37); withdrawn as a finding by owner decision 2026-10-20 (item 1)' },
  // Materiality band (owner decision 2026-10-20, item 2; review round 5 band): a difference smaller than this reads
  // "≈ same" — no ▲ / ▼, no better / worse words, no lever.
  same_abs_s: { value: 1, unit: 's', meaning: 'a difference in seconds (walk, wait, time lost per person) smaller than this reads "≈ same"', source: 'owner decision 2026-10-20 (materiality band, item 2)' },
  same_rel: { value: 0.05, unit: 'share of the reference value', meaning: 'a difference smaller than this share of the reference (A, or the threshold for a finding) reads "≈ same"', source: 'owner decision 2026-10-20 (materiality band, item 2)' },
  same_pp: { value: 0.02, unit: 'share (percentage points ÷ 100)', meaning: 'a difference of two shares smaller than 2 percentage points reads "≈ same"', source: 'A (owner decision 2026-10-20 named 1 s or 5 %; the share rule is the review round 3 value)' },
  // Held in a crowd (item 3): a zone is a finding when it holds people at least delay_min_ps person-seconds a day (ranked
  // with the queueing elements by person-seconds), and carries a lever when that is at least same_abs_s per arrived person.
  // Egress travel distance (item 8): NBC / VBBL 3.4.2.5 maximum travel distance to an exit, values from the owner.
  egress_travel_m: { value: 40, unit: 'm', meaning: 'travel distance from a desk to the nearest exit-stair door, building not sprinklered', source: 'NBC / VBBL 3.4.2.5, 40 m (owner decision 2026-10-20, item 8)' },
  egress_travel_m_sprinklered: { value: 45, unit: 'm', meaning: 'travel distance from a desk to the nearest exit-stair door, sprinklered building — the limit the verdict uses (sprinklered assumed, A)', source: 'NBC / VBBL 3.4.2.5, 45 m sprinklered (owner decision 2026-10-20, item 8); sprinklered assumed A' },
  cafe_seats: { value: 1.0, unit: 'peak people ÷ seats', meaning: 'café / kitchen peak occupancy above its seat targets: more people than seats at the busiest moment', source: 'owner decision 2026-10-20 (item 4, scorecard row "Coffee Bar peak ÷ seats")' },
} as const satisfies Record<string, Threshold>;

/** Q4 verdict basis (owner-proxy note 2026-10-20, owner question open): 'density' = the verdict sits on the outside-WC
 *  encounter rate divided by people per 100 m² (density-adjusted), the raw per-person-hour headline descriptive; 'raw' =
 *  the verdict on the raw per-person-hour rate. One constant so the owner's answer is a one-line switch. */
export const Q4_VERDICT_BASIS: 'density' | 'raw' = 'density';
export const Q4_INTERIM = 'provisional basis';

/** Materiality (owner decision 2026-10-20, item 2): is a difference `d` against a reference `ref` large enough to call?
 *  Seconds: |d| ≥ 1 s AND |d| ≥ 5 % of |ref|; shares: |d| ≥ 2 percentage points (A); anything else: |d| ≥ 5 % of |ref|. */
export function material(d: number, ref: number, kind: 'seconds' | 'share' | 'other'): boolean {
  if (!Number.isFinite(d)) return false;
  const a = Math.abs(d), rel = Math.abs(ref) > 0 ? a / Math.abs(ref) : Infinity;
  if (kind === 'share') return a >= THRESHOLDS.same_pp.value;
  if (kind === 'seconds') return a >= THRESHOLDS.same_abs_s.value && rel >= THRESHOLDS.same_rel.value;
  return rel >= THRESHOLDS.same_rel.value;
}
/** Kind of a unit for the materiality band. */
export const materialKind = (unit: string): 'seconds' | 'share' | 'other' => (unit === '%' ? 'share' : /^s\b|person-seconds|^s lost/.test(unit) ? 'seconds' : 'other');

export type ThresholdKey = keyof typeof THRESHOLDS;

/** A threshold source in plain words for the screen (R5-FIX9): 'A' reads "assumption, for the owner to confirm"; spec
 *  section numbers and source codes are left out (they stay in this table and the docs). */
export function plainSource(src: string): string {
  if (src.trim() === 'A') return 'assumption';
  const s = src
    .replace(/\bspec\s*§\s*[\d.]+(\s*\/\s*§?\s*[\d.]+)*/gi, '')
    .replace(/§\s*[\d.]+/g, '')
    .replace(/\((?:S\d+[\s,]*)+\)/g, '')
    .replace(/\bS\d+\b/g, '')
    .replace(/;\s*restriction to seated rooms A\b/, '; restricted to seated rooms (assumption)')
    .replace(/\bA\b(?=\s*\()/g, 'assumption')
    // No owner, date or process strings in what the user reads (UX loop 1, R6c).
    .replace(/\(?(?:A \()?(?:orchestrator proposal|owner(?:-proxy)?(?: decision| note| list)?)[^();]*\)?/gi, '').replace(/\b20\d\d-\d\d-\d\d\b/g, '')
    .replace(/\s{2,}/g, ' ').replace(/\(\s*\)/g, '').replace(/^[\s,;:]+|[\s,;:]+$/g, '');
  return s || 'published benchmark';
}

/** Lift dispatch interval of a link: the plan link's value wins over the run config (owner 2026-10-17), else the preset
 *  default (residential 60 s, office / mixed-use 25 s; spec §2.1 S10 S12). */
export function liftInterval(config: RunConfig, plan?: Plan, linkId?: string): number {
  const own = linkId ? plan?.vertical_links.find((v) => v.id === linkId)?.elevator?.interval_s : undefined;
  return own ?? config.parameters.elevator[config.preset === 'residential' ? 'residential' : 'office'].interval_s;
}

