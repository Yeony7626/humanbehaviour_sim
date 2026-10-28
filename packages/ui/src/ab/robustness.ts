// A/B robustness check (owner decision 2026-10-20, verbatim: "… and robustness checks that re-run A vs B with key
// assumptions varied and report whether the verdict holds"). Pure: the variant table, the variant run configs and the
// per-row comparison; the browser runner is ab/robustnessRun.ts.
//
// Rule (owner): a verdict HOLDS only if its sign and materiality class are unchanged in every variant. The class of a row
// is read from the mean paired difference B − A: '≈ same' when the materiality band calls it immaterial, else B better /
// B worse by the row's better direction. The CI is NOT used: a variant runs 3 paired seeds (fewer than the 5 of the base
// compare), so a CI-based verdict would turn to "= same" from the seed count alone (A). The base's own first 3 seeds are
// the control: a row whose class at seeds 1–3 already differs from its 5-seed class is "not tested" (too close to call at
// 3 seeds), so a reported flip is the assumption's doing, not the smaller sample's.
import { LIBRARY, programmesOf, resolveConfig, type EntryId, type PartialRunConfig, type Plan, type RunConfig } from '@behavior-sim/sim-core';
import { rowVerdict, type Row } from './scorecard';

/** Assumptions varied (label A: the orchestrator's proposal of 2026-10-20, owner to confirm). */
export type AssumptionId = 'trips' | 'lunch_out' | 'radius' | 'speed' | 'desk' | 'parcels' | 'courier_timing' | 'laundry';
export const ASSUMPTIONS: Record<AssumptionId, string> = {
  trips: 'intermediate trip rates (WC, café, print)',
  lunch_out: 'share eating lunch out of the building',
  radius: 'encounter radius',
  speed: 'free walking speed',
  desk: 'desk policy',
  // Step 3 (§11.5 "Step-3 library changes"): the six residential variants.
  parcels: 'parcel pickups and courier deliveries',
  courier_timing: 'time of day of parcel deliveries',
  laundry: 'laundry sessions a week',
};
/** Courier time-of-day blends of the two timing variants (§11.5: RM-1 day-heavy, RM-3 evening-heavy), as hour bands. */
const COURIER_BANDS: Record<string, [number, number, number][]> = {
  day: [[7, 9, 0.05 * 2 / 3], [9, 18, 0.9], [18, 21, 0.05], [21, 22, 0.05 / 3]],
  evening: [[7, 9, 0.24 * 2 / 3], [9, 18, 0.42], [18, 21, 0.34], [21, 22, 0.24 / 3]],
};
const bandsOf = (b: [number, number, number][]) => { const out = new Array<number>(24).fill(0); for (const [h0, h1, x] of b) for (let h = h0; h < h1; h++) out[h] += x / (h1 - h0); return out.map((x) => round(x)); };

export interface Variant { id: string; assumption: AssumptionId; /** "trip rates × 0.7" */ label: string; /** Programme entry it applies to, or "all" (§11.5). */ applies_to?: EntryId | 'all' }

/** THE variant set (A) and the run settings of the check. */
export const ROBUSTNESS = {
  /** Paired seeds per variant (A): the base's first three, so the base's own seeds 1–3 are the control. */
  seeds: [1, 2, 3],
  /** The library's ordered list (`LIBRARY.generic.robustness`; owner 2026-10-22, D1–D10, step 2, §11.5), all nine. A
   *  plan pair runs the ones `variantsFor` selects by `applies_to`. */
  variants: LIBRARY.generic.robustness.map((r) => ({ id: r.id, assumption: r.assumption as AssumptionId, label: r.label, applies_to: r.applies_to })) as Variant[],
  source: 'A (orchestrator proposal 2026-10-20, owner to confirm)',
} as const;

/**
 * The variants of a plan pair (§11.5 "Generic part"): the library records whose `applies_to` is "all" or a programme of
 * plan A or plan B (`programmesOf`), in list order. ARCH540 A / B keep all nine; `residential-floor` gets the four "all".
 */
export function variantsFor(planA: Pick<Plan, 'rooms'>, planB: Pick<Plan, 'rooms'>, config: Pick<RunConfig, 'preset' | 'scenario'>): Variant[] {
  const ps = new Set<string>([...programmesOf(planA, config), ...programmesOf(planB, config)]);
  return ROBUSTNESS.variants.filter((v) => v.applies_to === undefined || v.applies_to === 'all' || ps.has(v.applies_to));
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export function merge<T>(base: T, over: unknown): T {
  if (!isObj(base) || !isObj(over)) return (over === undefined ? base : over) as T;
  const out: Record<string, unknown> = { ...base };
  for (const k of Object.keys(over)) out[k] = merge((base as Record<string, unknown>)[k], over[k]);
  return out as T;
}
export const round = (x: number) => Math.round(x * 1e6) / 1e6;

/**
 * The run config of a variant: the base A/B config with one assumption changed, read from the resolved base values.
 * Trip rates scale every `intermediate.per_day` entry; the lunch-out share moves and desk / café keep their ratio (A);
 * walking speed scales the free-speed mean and sd (every person × f; Kladek's factor multiplies each person's free speed,
 * so congested speeds follow); the radius sets `encounter.r_m` (detector and "sits near" codes); desk = the other policy.
 */
export function variantConfig(base: PartialRunConfig, v: Variant | string): PartialRunConfig {
  const vv = typeof v === 'string' ? ROBUSTNESS.variants.find((x) => x.id === v) : v;
  if (!vv) throw new RangeError(`unknown robustness variant ${String(v)}`);
  const c = resolveConfig(base), P = c.parameters;
  const num = Number(vv.id.replace(/^.*-/, ''));
  let over: unknown;
  switch (vv.assumption) {
    case 'trips': over = { parameters: { intermediate: { per_day: Object.fromEntries(Object.entries(P.intermediate.per_day).map(([k, x]) => [k, round((x ?? 0) * num)])) } } }; break;
    case 'lunch_out': {
      const L = P.lunch.location, rest = L.desk + L['cafe-kitchen'], k = rest > 0 ? (1 - num) / rest : 0;
      over = { parameters: { lunch: { location: { desk: round(L.desk * k), 'cafe-kitchen': round(L['cafe-kitchen'] * k), out: num } } } };
      break;
    }
    case 'radius': over = { parameters: { encounter: { r_m: num } } }; break;
    case 'speed': over = { parameters: { speed: { free_mean_mps: round(P.speed.free_mean_mps * num), free_sd_mps: round(P.speed.free_sd_mps * num) } } }; break;
    case 'desk': over = { occupancy: { desk_policy: c.occupancy.desk_policy === 'hot-desk' ? 'assigned' : 'hot-desk' } }; break;
    // Step 3 residential variants (§11.5): parcels × 0.6 / × 1.6 (pickups and couriers), courier timing day / evening,
    // laundry 1.0 / 2.5 sessions a week. A config without the residential block is unchanged.
    case 'parcels': {
      const R = c.residential;
      if (!R) break;
      over = { residential: { activities: { 'parcel-pickup': { per_unit_day: round((R.activities['parcel-pickup']?.per_unit_day ?? 0) * num) } }, couriers: { 'parcel-courier': { per_unit_day: round((R.couriers['parcel-courier']?.per_unit_day ?? 0) * num) } } } };
      break;
    }
    case 'courier_timing': {
      const b = COURIER_BANDS[vv.id.replace(/^courier-/, '')];
      if (!c.residential || !b) break;
      over = { residential: { couriers: { 'parcel-courier': { profile: { weekday: bandsOf(b), weekend: bandsOf(b) } } } } };
      break;
    }
    case 'laundry': if (c.residential) over = { residential: { activities: { laundry: { per_unit_day: round(num / 7) } } } }; break;
  }
  return merge(base, over);
}
/** Plain label of a variant against a base config ("the other desk policy" → "hot-desking"). */
export function variantLabel(v: Variant, base?: PartialRunConfig): string {
  if (v.assumption !== 'desk' || !base) return v.label;
  return resolveConfig(base).occupancy.desk_policy === 'hot-desk' ? 'assigned desks (base: hot-desking)' : 'hot-desking (base: assigned desks)';
}

/** Direction class of a row from its mean paired difference (no CI): null = a row without a verdict. */
export type DirClass = 'better' | 'worse' | 'same';
export function dirClass(x: Pick<Row, 'def' | 'd' | 'na' | 'perPerson' | 'descriptive' | 'better'>): DirClass | 'missing' | null {
  const v = rowVerdict(x);
  if (v === 'na' || v === 'descriptive' || v === 'secondary') return null;
  if (!Number.isFinite(x.d.mean)) return 'missing';
  if (x.d.material === false || x.d.mean === 0) return 'same';
  if (!x.def.better) return null;
  return (x.def.better === 'lower') === (x.d.mean < 0) ? 'better' : 'worse';
}
export const CLASS_WORDS: Record<DirClass, string> = { better: 'B better', worse: 'B worse', same: '≈ same' };

export interface Flip { variant: string; assumption: AssumptionId; label: string; to: DirClass | 'missing' }
export type RobustStatus = 'holds' | 'depends' | 'not tested' | 'pending';
export interface RowRobustness {
  key: string; status: RobustStatus;
  /** The base verdict class (5 seeds). */ base: DirClass | null;
  flips: Flip[];
  /** Variants that gave this row a class (of those finished). */ tested: number; finished: number; total: number;
  reason?: string;
}

/** Base class of a row (the verdict being tested), or why it is not tested. */
function baseClass(x: Row): { cls: DirClass | null; reason?: string } {
  const v = rowVerdict(x);
  if (v === 'na') return { cls: null, reason: 'n/a on this plan' };
  if (v === 'descriptive' || v === 'secondary') return { cls: null, reason: 'descriptive row: no verdict to test' };
  if (v === 'none') return { cls: null, reason: 'no verdict at base (one seed or no data)' };
  if (v === 'same' && x.d.material !== false) return { cls: null, reason: 'no clear difference at base (the 95 % CI includes 0): no direction to test' };
  return { cls: v === 'same' ? 'same' : v };
}

/**
 * Per scorecard row: holds / depends on <assumption> (which variant flips it, and to what) / not tested (why) / pending.
 * `control` = the base rows at the variant seeds (the base's seeds 1–3); `variants` in table order, null = not finished.
 */
export function robustness(baseRows: readonly Row[], control: readonly Row[] | null, variants: readonly { v: Variant; rows: readonly Row[] | null; label?: string }[]): Map<string, RowRobustness> {
  const out = new Map<string, RowRobustness>();
  const ctrl = new Map((control ?? []).map((x) => [x.key, x]));
  const total = variants.length, finished = variants.filter((x) => x.rows).length;
  for (const row of baseRows) {
    const b = baseClass(row);
    const r: RowRobustness = { key: row.key, status: 'not tested', base: b.cls, flips: [], tested: 0, finished, total, reason: b.reason };
    out.set(row.key, r);
    if (!b.cls) continue;
    const c = ctrl.get(row.key), cc = c ? dirClass(c) : null;
    if (control && cc !== b.cls) { r.reason = `seeds ${ROBUSTNESS.seeds.join('–')} alone read ${cc && cc !== 'missing' ? CLASS_WORDS[cc] : 'no value'}: too close to call with ${ROBUSTNESS.seeds.length} seeds, so the variants cannot test it`; continue; }
    for (const { v, rows, label } of variants) {
      if (!rows) continue;
      const vr = rows.find((x) => x.key === row.key), k = vr ? dirClass(vr) : 'missing';
      if (k === null || k === 'missing') continue;
      r.tested++;
      if (k !== b.cls) r.flips.push({ variant: v.id, assumption: v.assumption, label: label ?? v.label, to: k });
    }
    r.reason = undefined;
    r.status = r.flips.length ? 'depends' : finished < total ? 'pending' : r.tested ? 'holds' : 'not tested';
    if (r.status === 'not tested') r.reason = 'no variant gave this row a value';
  }
  return out;
}

/** The badge text of a row: "holds", "depends on lunch out", "not tested", "holds so far (4 of 9)". */
export function badgeText(r: RowRobustness): string {
  if (r.status === 'holds') return r.tested < r.total ? `holds (${r.tested} of ${r.total} variants)` : 'holds';
  if (r.status === 'depends') return `depends on ${[...new Set(r.flips.map((f) => ASSUMPTIONS[f.assumption]))].join(', ')}`;
  if (r.status === 'pending') return `holds so far (${r.finished} of ${r.total})`;
  return 'not tested';
}
/** The full sentence of a row: base class, then each flip ("lunch out of the building 0.35: B better → ≈ same"). */
export function robustSentence(r: RowRobustness): string {
  if (r.status === 'not tested' || !r.base) return `Not tested: ${r.reason ?? 'no verdict'}.`;
  const base = CLASS_WORDS[r.base];
  if (r.status === 'depends') return `Depends: ${r.flips.map((f) => `${f.label}: ${base} → ${f.to === 'missing' ? 'no value' : CLASS_WORDS[f.to]}`).join('; ')}.`;
  if (r.status === 'pending') return `${base} holds in the ${r.tested} variants finished so far (${r.finished} of ${r.total}).`;
  return `${base} holds under all ${r.tested} tested assumption variants.`;
}
