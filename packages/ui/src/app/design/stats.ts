// Multi-seed statistics for every number the design views show (spec §13 P5: N seeds, CI = t₀.₉₇₅ × s / √N).
import { tQuantile } from '../../runset/aggregate';
import { fmt, fmtStat as fmtStatRule, type NumKind } from '../../charts/format';

/** Mean ± CI over seeds. `exact`: a plan-geometry number with no seed variance (shown without ±). */
export interface Stat { n: number; mean: number; sd: number; ci: number; exact: boolean }

/** Sample statistics over finite values; n = 1 ⇒ ci NaN (single seed, labelled), n = 0 ⇒ mean NaN. */
export function statOf(values: readonly number[]): Stat {
  const v = values.filter(Number.isFinite), n = v.length;
  if (!n) return { n: 0, mean: NaN, sd: NaN, ci: NaN, exact: false };
  const mean = v.reduce((s, x) => s + x, 0) / n;
  const sd = n > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)) : 0;
  return { n, mean, sd, ci: n > 1 ? (tQuantile(0.975, n - 1) * sd) / Math.sqrt(n) : NaN, exact: false };
}

export const exactStat = (v: number): Stat => ({ n: 1, mean: v, sd: 0, ci: 0, exact: true });

/**
 * Paired difference B − A over seeds (A/B runs are paired by seed): Δᵢ = Bᵢ − Aᵢ, mean ± t₀.₉₇₅(N−1) × sd(Δ) / √N (A).
 * `clear` iff the CI excludes 0; exact (geometry) numbers are clear whenever they differ.
 */
export interface Delta { mean: number; ci: number; rel: number; clear: boolean; verdict: 'clear difference' | 'within noise' | 'geometry: exact' | 'single seed' | 'no data';
  /** Materiality band (owner decision 2026-10-20, item 2; thresholds `material`): false = the difference is smaller than
   *  1 s or 5 % (shares: 2 percentage points) and reads "≈ same". Undefined = not assessed (treated as material). */
  material?: boolean }
export function pairedDelta(a: readonly number[], b: readonly number[], exact = false): Delta {
  const am = statOf(a).mean;
  if (exact) {
    const d = (b[0] ?? NaN) - (a[0] ?? NaN);
    return { mean: d, ci: 0, rel: am ? d / Math.abs(am) : NaN, clear: Number.isFinite(d) && Math.abs(d) > 1e-9, verdict: Number.isFinite(d) ? 'geometry: exact' : 'no data' };
  }
  const ds: number[] = [];
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (Number.isFinite(a[i]) && Number.isFinite(b[i])) ds.push(b[i] - a[i]);
  const s = statOf(ds);
  if (!s.n) return { mean: NaN, ci: NaN, rel: NaN, clear: false, verdict: 'no data' };
  const rel = am ? s.mean / Math.abs(am) : NaN;
  if (s.n < 2) return { mean: s.mean, ci: NaN, rel, clear: false, verdict: 'single seed' };
  const clear = Math.abs(s.mean) > s.ci + 1e-12;
  return { mean: s.mean, ci: s.ci, rel, clear, verdict: clear ? 'clear difference' : 'within noise' };
}

/**
 * Mean and CI at the precision of the CI (P6 review round 1, DS5): the CI to 2 significant figures, the mean rounded to
 * the same decimal place ("2031 ± 460" → "2030 ± 460", "13.75 ± 0.42" → "13.75 ± 0.42", "0.0312 ± 0.0081"). A CI of 0 /
 * NaN falls back to `fmt(v, digits)`. Values are already scaled (e.g. × 100 for %).
 */
export function fmtMeanCi(mean: number, ci: number, digits = 1): [string, string] {
  if (!Number.isFinite(mean)) return ['—', ''];
  if (!(Number.isFinite(ci) && ci > 0)) return [fmt(mean, digits), Number.isFinite(ci) ? fmt(ci, digits) : ''];
  const mag = Math.floor(Math.log10(ci)), step = 10 ** (mag - 1), dec = Math.max(0, Math.min(6, 1 - mag));
  const r = (v: number) => { const x = Math.round(v / step) * step; return dec ? x.toFixed(dec) : String(Math.round(x)); };
  const m = r(mean);
  return [m === '-0' || /^-0\.0*$/.test(m) ? m.slice(1) : m, r(ci)];
}

/** "48.3 ± 3.1 s" · "16.3 s" (geometry) · "5 s (1 seed)": the one rounding rule of charts/format.ts (R4-FIX6c). */
export const fmtStat = (s: Stat, unit: string, digits = 1, scale = 1, kind?: NumKind): string => fmtStatRule(s, unit, digits, scale, kind);
