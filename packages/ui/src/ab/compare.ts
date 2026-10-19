// Plan A/B at the same scenario (goal doc; architecture node UI "plan A/B at same scenario"; spec §2.4 scenario, §4 run
// set, §13 P6 `ab.requires_same_scenario`). Two plan options are compared only when their run configs resolve to the same
// §2.4 scenario; the plans themselves may differ (that is what A/B compares).
import { canonicalJson, resolveConfig, type PartialRunConfig, type RunConfig, type RunRecord } from '@behavior-sim/sim-core';
import { aggregate, type MetricStat } from '../runset/aggregate';

/** One plan option: its run config and its run records (one per seed). */
export interface AbSide { config: PartialRunConfig; records: RunRecord[] }

export type AbErrorCode = 'E_AB_SCENARIO' | 'E_AB_PAIRING' | 'E_AB_PRESET';
export type AbError = Error & { code: AbErrorCode; field: string };

export interface AbMetric { a: MetricStat; b: MetricStat; delta: number; delta_rel: number }
export interface AbResult {
  scenario: RunConfig['scenario'];
  seeds: number[];
  build_hash: string;
  plans: { a: { id: string; hash: string }; b: { id: string; hash: string } };
  /** Metrics both sides report: per-side mean / sd / CI over seeds (runset `aggregate`) and Δ = mean B − mean A. */
  metrics: Record<string, AbMetric>;
}

const fail = (code: AbErrorCode, field: string, message: string): never => {
  const e = new Error(`${code}: ${message}`) as AbError;
  e.code = code; e.field = field;
  throw e;
};

/** §2.4 fields, in spec order (any further key a later config version adds is compared too). */
export const SCENARIO_FIELDS = ['day_type', 'weekday', 'window', 'occupancy_fraction', 'levels_in_run', 'arrival_share', 'population_surge', 'hybrid'] as const;

/** Throws E_AB_SCENARIO naming the first §2.4 field whose resolved value differs. */
export function checkSameScenario(a: PartialRunConfig, b: PartialRunConfig): RunConfig['scenario'] {
  const sa = resolveConfig(a).scenario, sb = resolveConfig(b).scenario;
  const keys = [...new Set<string>([...SCENARIO_FIELDS, ...Object.keys(sa), ...Object.keys(sb)])];
  for (const k of keys) {
    const va = (sa as Record<string, unknown>)[k], vb = (sb as Record<string, unknown>)[k];
    if (canonicalJson(va) !== canonicalJson(vb))
      fail('E_AB_SCENARIO', k, `scenario.${k} differs: A has ${canonicalJson(va)}, B has ${canonicalJson(vb)} — A/B compares plan options at the same scenario only`);
  }
  return sa;
}

const seedList = (s: AbSide) => s.records.map((r) => r.seed).sort((x, y) => x - y);

/**
 * Compare two plan options. Order of checks: (1) same scenario (E_AB_SCENARIO, the gate line) — always first, so a
 * scenario difference is never reported as anything else; (2) build rules (decisions.md 2026-10-17 A/B pairing): the
 * same seed list and one build_hash on both sides (E_AB_PAIRING), and the same preset (E_AB_PRESET, owner question (i), A);
 * (3) per-side run-set aggregation over the N paired seeds (`aggregate`, which also refuses mixed plan / config hashes
 * within a side; config.hash leaves the seed out, spec §2.6).
 */
export function abCompare(a: AbSide, b: AbSide): AbResult {
  const scenario = checkSameScenario(a.config, b.config);
  const pa = resolveConfig(a.config).preset, pb = resolveConfig(b.config).preset;
  if (pa !== pb) fail('E_AB_PRESET', 'preset', `preset differs: A is ${pa}, B is ${pb}`);
  if (!a.records.length || !b.records.length) fail('E_AB_PAIRING', 'records', 'each side needs at least one run record');
  const sa = seedList(a), sb = seedList(b);
  if (canonicalJson(sa) !== canonicalJson(sb)) fail('E_AB_PAIRING', 'seed', `seed lists differ: A [${sa.join(', ')}], B [${sb.join(', ')}] — A/B runs are paired by seed`);
  const builds = new Set([...a.records, ...b.records].map((r) => r.build_hash));
  if (builds.size > 1) fail('E_AB_PAIRING', 'build_hash', `build_hash differs across the runs (${[...builds].join(', ')}) — no cross-build compare`);
  const ga = aggregate(a.records), gb = aggregate(b.records);
  const metrics: Record<string, AbMetric> = {};
  for (const k of Object.keys(ga.metrics)) {
    const ma = ga.metrics[k], mb = gb.metrics[k];
    if (!mb) continue;
    const delta = mb.mean - ma.mean;
    metrics[k] = { a: ma, b: mb, delta, delta_rel: ma.mean !== 0 ? delta / Math.abs(ma.mean) : NaN };
  }
  return {
    scenario, seeds: sa, build_hash: [...builds][0],
    plans: { a: { ...a.records[0].plan }, b: { ...b.records[0].plan } }, metrics,
  };
}
