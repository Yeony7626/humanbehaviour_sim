// Number formatting shared by charts, design panels and plain-TS design logic (no React here).
export const fmt = (v: number, d = 2) => (Number.isInteger(v) ? String(v) : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(d));

/** Mean ± CI over seeds (structurally the design Stat). */
export interface StatLike { n: number; mean: number; ci: number; exact: boolean }
/** What a number counts: people → 1 decimal; a percentage or percentage points → whole; else 3 significant figures. */
export type NumKind = 'people' | 'pct' | 'sig';

/** Decimal places that show |v| to `sig` significant figures (negative = round to tens, hundreds…). */
export const sigDecimals = (v: number, sig = 3) => (v === 0 || !Number.isFinite(v) ? 0 : Math.min(6, sig - 1 - Math.floor(Math.log10(Math.abs(v)))));
/** v rounded to `dec` decimal places (dec < 0: to 10^−dec), as text without "-0". */
export function atDecimals(v: number, dec: number): string {
  if (!Number.isFinite(v)) return '—';
  const s = dec >= 0 ? v.toFixed(dec) : String(Math.round(v / 10 ** -dec) * 10 ** -dec);
  return /^-0(\.0*)?$/.test(s) ? s.slice(1) : s;
}
/** The kind of a unit string: people counts, percentages / percentage points, or anything else. */
export const kindOfUnit = (unit: string): NumKind => (/^(people|persons?|arrived)\b/.test(unit.trim()) ? 'people' : /^(%|pp)$/.test(unit.trim()) ? 'pct' : 'sig');

/**
 * One rounding rule for every mean ± CI (P6 visual review round 4, R4-FIX6c; replaces the round-3 "CI to 2 significant
 * figures"): the mean to 3 significant figures and the CI at the mean's decimal place, or finer only when the mean is
 * smaller than its CI ("69.9 ± 0.1", "28.6 ± 0.7", "0.137 ± 0.007", "263 ± 3"); people to 1 decimal ("263.2 ± 3.1");
 * percentages whole ("28 ± 3 %"). Values are already scaled (× 100 for %).
 */
export function fmtMeanCi3(mean: number, ci: number, kind: NumKind = 'sig'): [string, string] {
  if (!Number.isFinite(mean)) return ['—', ''];
  let dec = kind === 'people' ? 1 : kind === 'pct' ? 0 : sigDecimals(mean);
  // A mean smaller than its CI (or 0) is shown at the CI's own precision (2 significant figures), never "0.0200 ± 0.5000".
  if (kind === 'sig' && Number.isFinite(ci) && ci > 0 && Math.abs(mean) < ci) dec = Math.min(6, 1 - Math.floor(Math.log10(ci)));
  return [atDecimals(mean, dec), Number.isFinite(ci) ? atDecimals(ci, dec) : ''];
}

/** Trailing zeros after the decimal point dropped ("5.00" → "5", "16.30" → "16.3"): a value shown without a CI. */
const trim = (s: string) => (s.includes('.') ? s.replace(/\.?0+$/, '') : s);

/** "48.3 ± 3.1 s" · "16.3 s" (exact geometry) · "5 s (1 seed)". `scale` multiplies (100 for %); `kind` defaults from the
 *  unit (people → 1 decimal, % → whole). `_digits` is kept for the old call sites and ignored (one rule). */
export function fmtStat(s: StatLike, unit: string, _digits = 1, scale = 1, kind: NumKind = kindOfUnit(unit)): string {
  if (!Number.isFinite(s.mean)) return '—';
  const u = unit ? ` ${unit}` : '';
  if (s.exact) return `${fmtNum(s.mean * scale, kind)}${u}`;
  if (s.n < 2 || !Number.isFinite(s.ci)) return `${fmtNum(s.mean * scale, kind)}${u} (1 seed)`;
  const [m, c] = fmtMeanCi3(s.mean * scale, s.ci * scale, kind);
  return `${m} ± ${c}${u}`;
}

/** A single value by the same rule (3 significant figures; people 1 decimal; % whole), no CI, trailing zeros dropped. */
export const fmtNum = (v: number, kind: NumKind = 'sig') => (kind === 'people' ? atDecimals(v, 1) : kind === 'pct' ? atDecimals(v, 0) : trim(atDecimals(v, sigDecimals(v))));
