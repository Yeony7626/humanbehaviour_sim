// Run-set aggregation (spec §4 run-set rule, §13 P5): mean, sample sd and 95 % CI half-width per summary.metrics key
// over N seeds. Records must share build_hash, plan.hash and config.hash; only the seed (and run id) may differ —
// config.hash leaves run.seed out (spec §2.6, owner 2026-10-18), so the N runs of one config form one set.
import type { RunRecord } from '@behavior-sim/sim-core';

export interface MetricStat { n: number; mean: number; sd: number; ci: number }
export interface RunSetSummary { n: number; seeds: number[]; build_hash: string; plan_hash: string; config_hash: string; metrics: Record<string, MetricStat> }

export type RunSetError = Error & { code: 'E_RUNSET_MISMATCH' | 'E_RUNSET_EMPTY' };

const fail = (code: RunSetError['code'], message: string): never => {
  const e = new Error(`${code}: ${message}`) as RunSetError;
  e.code = code;
  throw e;
};

const KEYS: [string, (r: RunRecord) => string][] = [
  ['build_hash', (r) => r.build_hash],
  ['plan.hash', (r) => r.plan.hash],
  ['config.hash', (r) => r.config.hash],
];

/** Refuses (E_RUNSET_MISMATCH, naming the field) any record whose build / plan / config hash differs from the first. */
export function checkRunSet(records: readonly RunRecord[]): void {
  if (!records.length) fail('E_RUNSET_EMPTY', 'no run records');
  const first = records[0];
  for (const r of records)
    for (const [field, get] of KEYS)
      if (get(r) !== get(first)) fail('E_RUNSET_MISMATCH', `${field} differs: run ${r.run_id} has ${get(r)}, run ${first.run_id} has ${get(first)}`);
}

/**
 * Aggregate run records over seeds. Per summary.metrics key, over the records that report it (a run with no data for a
 * metric omits it): n, mean, sample sd (n − 1) and CI half-width t₀.₉₇₅(n − 1) × sd / √n. n = 1 ⇒ sd 0, ci NaN (A).
 */
export function aggregate(records: readonly RunRecord[]): RunSetSummary {
  checkRunSet(records);
  const values = new Map<string, number[]>();
  for (const r of records)
    for (const [k, v] of Object.entries(r.summary.metrics)) if (typeof v === 'number' && Number.isFinite(v)) {
      if (!values.has(k)) values.set(k, []);
      values.get(k)!.push(v);
    }
  const metrics: Record<string, MetricStat> = {};
  for (const k of [...values.keys()].sort()) {
    const v = values.get(k)!, n = v.length;
    const mean = v.reduce((s, x) => s + x, 0) / n;
    const sd = n > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)) : 0;
    metrics[k] = { n, mean, sd, ci: n > 1 ? (tQuantile(0.975, n - 1) * sd) / Math.sqrt(n) : NaN };
  }
  const first = records[0];
  return { n: records.length, seeds: records.map((r) => r.seed), build_hash: first.build_hash, plan_hash: first.plan.hash, config_hash: first.config.hash, metrics };
}

/** Student-t quantile for p ∈ (0.5, 1) and df > 0, by bisection on the CDF (regularised incomplete beta). */
export function tQuantile(p: number, df: number): number {
  let lo = 0, hi = 1;
  while (tCdf(hi, df) < p) hi *= 2;
  for (let i = 0; i < 200 && hi - lo > 1e-13 * hi; i++) {
    const mid = (lo + hi) / 2;
    if (tCdf(mid, df) < p) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** P(T ≤ t) for t ≥ 0: 1 − ½ I_x(df/2, ½), x = df / (df + t²). */
function tCdf(t: number, df: number): number {
  return 1 - 0.5 * betaInc(df / (df + t * t), df / 2, 0.5);
}

function lnGamma(z: number): number {
  // Lanczos (g = 7, n = 9).
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  z -= 1;
  let x = c[0];
  for (let i = 1; i < 9; i++) x += c[i] / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

/** Regularised incomplete beta I_x(a, b) (continued fraction, Lentz). */
function betaInc(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x > (a + 1) / (a + b + 2)) return 1 - (front * betaCf(1 - x, b, a)) / b;
  return (front * betaCf(x, a, b)) / a;
}

function betaCf(x: number, a: number, b: number): number {
  const tiny = 1e-300;
  let c = 1, d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return h;
}

export interface PairedDifference {
  /** Seeds present on both sides (ascending): the pairs. */ n: number; seeds: number[];
  /** Seeds present on one side only: left out and named (§11.2). */ unpaired: number[];
  /** Per summary metric: Δ = variant − base per paired seed; mean, sample sd, CI half-width t₀.₉₇₅,N−1 × s_Δ ÷ √N. */
  metrics: Record<string, MetricStat>;
}

/**
 * Paired difference of a tier-2 variant against its base (spec §11.2 "Paired difference"; owner 2026-10-22, tier 2):
 * seed s of the variant pairs with seed s of the base (common random numbers). The two sides have different plan
 * hashes, so this does not check them as one run set; each side is one run set on its own. N = 1 ⇒ sd 0, ci NaN (the
 * sign only).
 */
export function pairedDifference(base: readonly RunRecord[], variant: readonly RunRecord[]): PairedDifference {
  const B = new Map(base.map((r) => [r.seed, r])), V = new Map(variant.map((r) => [r.seed, r]));
  const seeds = [...B.keys()].filter((s) => V.has(s)).sort((a, b) => a - b);
  const unpaired = [...new Set([...B.keys(), ...V.keys()])].filter((s) => !(B.has(s) && V.has(s))).sort((a, b) => a - b);
  const deltas = new Map<string, number[]>();
  for (const s of seeds) {
    const mb = B.get(s)!.summary.metrics, mv = V.get(s)!.summary.metrics;
    for (const k of Object.keys(mb)) {
      const a = mb[k], b = mv[k];
      if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) continue;
      if (!deltas.has(k)) deltas.set(k, []);
      deltas.get(k)!.push(b - a);
    }
  }
  const metrics: Record<string, MetricStat> = {};
  for (const k of [...deltas.keys()].sort()) {
    const d = deltas.get(k)!, n = d.length;
    const mean = d.reduce((s, x) => s + x, 0) / n;
    const sd = n > 1 ? Math.sqrt(d.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)) : 0;
    metrics[k] = { n, mean, sd, ci: n > 1 ? (tQuantile(0.975, n - 1) * sd) / Math.sqrt(n) : NaN };
  }
  return { n: seeds.length, seeds, unpaired, metrics };
}
