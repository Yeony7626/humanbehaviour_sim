// Every threshold that turns a number into a finding, with its source: a spec band (§2.1 / §11 / §12 / §1.4) or **A**
// (coding-agent assumption, P6 rework, listed in the hand-over for the owner). The findings panel imports this table and
// shows the source with each finding; nothing else in the UI may hard-code a finding threshold.
import { LIBRARY, valNum, type LibraryThresholdKey, type Plan, type RunConfig } from '@behavior-sim/sim-core';

export interface Threshold { value: number; unit: string; meaning: string; source: string }

// Owner 2026-10-22, D1–D10, step 2 (spec §11.5 "Generic part"): the table lives in the programme library
// (`LIBRARY.generic.thresholds`: every key, value as a Val, unit, meaning and source verbatim); this is its view,
// deep-equal to the table it replaced.
export const THRESHOLDS = Object.fromEntries(Object.entries(LIBRARY.generic.thresholds).map(([k, r]) => [k, { value: valNum(r.value), unit: r.unit, meaning: r.meaning, source: r.source }])) as { readonly [K in LibraryThresholdKey]: Threshold };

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
  return own ?? config.parameters.elevator[LIBRARY.presets[config.preset]?.elevator ?? 'office'].interval_s;
}

