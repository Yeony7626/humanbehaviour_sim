// Number formatting shared by charts, design panels and plain-TS design logic (no React here).
export const fmt = (v: number, d = 2) => (Number.isInteger(v) ? String(v) : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(d));

/** Mean ± CI over seeds (structurally the design Stat). */
export interface StatLike { n: number; mean: number; ci: number; exact: boolean }
/** What a number counts: people → 1 decimal; a percentage or percentage points → whole; a count of crossings or trips →
 *  whole; else 3 significant figures. */
export type NumKind = 'people' | 'pct' | 'sig' | 'count';

/** Decimal places that show |v| to `sig` significant figures (negative = round to tens, hundreds…). */
export const sigDecimals = (v: number, sig = 3) => (v === 0 || !Number.isFinite(v) ? 0 : Math.min(6, sig - 1 - Math.floor(Math.log10(Math.abs(v)))));
/** v rounded to `dec` decimal places (dec < 0: to 10^−dec), as text without "-0". */
export function atDecimals(v: number, dec: number): string {
  if (!Number.isFinite(v)) return '—';
  const s = dec >= 0 ? v.toFixed(dec) : String(Math.round(v / 10 ** -dec) * 10 ** -dec);
  return /^-0(\.0*)?$/.test(s) ? s.slice(1) : s;
}
/** The kind of a unit string: people counts, percentages / percentage points, or anything else. */
export const kindOfUnit = (unit: string): NumKind => (/^(people|persons?|arrived)(\s|$)/.test(unit.trim()) ? 'people' : /^(%|pp|percentage points)$/.test(unit.trim()) ? 'pct' : 'sig');

/**
 * One rounding rule for every mean ± CI (P6 visual review round 4, R4-FIX6c; replaces the round-3 "CI to 2 significant
 * figures"): the mean to 3 significant figures and the CI at the mean's decimal place, or finer only when the mean is
 * smaller than its CI ("69.9 ± 0.1", "28.6 ± 0.7", "0.137 ± 0.007", "263 ± 3"); people to 1 decimal ("263.2 ± 3.1");
 * percentages whole ("28 ± 3 %"). Values are already scaled (× 100 for %).
 */
/** Decimal places of a mean by its kind (before the CI extends them): people 1, % and counts whole, else 3 significant
 *  figures. */
export const baseDecimals = (mean: number, kind: NumKind = 'sig') => (kind === 'people' ? 1 : kind === 'pct' || kind === 'count' ? 0 : sigDecimals(mean));
/** Most decimals a mean ± CI ever gets (a CI under 10⁻⁶ of its unit is printed as no spread). */
const MAX_DEC = 6;
/** True when `v` rounded to `dec` places shows a non-zero digit. */
const showsDigit = (v: number, dec: number) => /[1-9]/.test(atDecimals(Math.abs(v), dec));

/**
 * The one mean ± CI rule (P6 visual review round 5, R5-FIX9; extends round 4's R4-FIX6c): the mean to 3 significant
 * figures (people 1 decimal, % and counts whole), the CI at the mean's decimal place, both extended one decimal at a time
 * until the CI shows a non-zero digit, so "± 0" is never printed ("7.1 ± 0.3 %", "69.7 ± 0.4 %", "263.2 ± 3.1"). A mean
 * smaller than its CI is shown at the CI's precision ("0.02 ± 0.50" never "0.0200 ± 0.5000"). `minDec` raises the
 * starting place (a B − A delta printed at its values' place). Values are already scaled (× 100 for %). Returns
 * [mean, ci]; ci is '' when there is no CI, '0' only when the CI is exactly 0 (the caller prints no spread).
 */
export function meanCiParts(mean: number, ci: number, kind: NumKind = 'sig', minDec = -Infinity, atDec?: number): [string, string] {
  if (!Number.isFinite(mean)) return ['—', ''];
  // `atDec`: start exactly at this place (a B − A delta at its values' place, "−0.5 s", R5-FIX8).
  let dec = atDec !== undefined ? atDec : Math.max(baseDecimals(mean, kind), minDec);
  if (atDec === undefined && kind === 'sig' && Number.isFinite(ci) && ci > 0 && Math.abs(mean) < ci) dec = Math.max(dec, Math.min(MAX_DEC, 1 - Math.floor(Math.log10(ci))));
  if (!Number.isFinite(ci)) return [atDecimals(mean, Math.min(MAX_DEC, dec)), ''];
  if (!(ci > 0)) return [atDecimals(mean, Math.min(MAX_DEC, dec)), '0'];
  while (dec < MAX_DEC && !showsDigit(ci, dec)) dec++;
  // A CI below the last place shown is no spread at all (the caller prints the mean alone), never "± 0.000000".
  if (!showsDigit(ci, dec)) return [atDecimals(mean, Math.min(MAX_DEC, atDec ?? baseDecimals(mean, kind))), '0'];
  return [atDecimals(mean, dec), atDecimals(ci, dec)];
}
/** @deprecated round-4 name of `meanCiParts`. */
export const fmtMeanCi3 = (mean: number, ci: number, kind: NumKind = 'sig') => meanCiParts(mean, ci, kind);

/** Trailing zeros after the decimal point dropped ("5.00" → "5", "16.30" → "16.3"): a value shown without a CI. */
const trim = (s: string) => (s.includes('.') ? s.replace(/\.?0+$/, '') : s);

/**
 * Every mean ± CI string of the UI (R5-FIX9): Answer, finding cards, Q tables, drawer tiles, gutter and core callouts,
 * scorecard and CSV display. "48.3 ± 3.1 s" · "16.3 s" (exact geometry) · "5 s (1 seed)" · "12 s (same in every run)"
 * when the seeds agree exactly. `scale` multiplies (100 for %); `kind` defaults from the unit.
 */
export function formatMeanCI(s: StatLike, unit = '', scale = 1, kind: NumKind = kindOfUnit(unit)): string {
  if (!Number.isFinite(s.mean)) return '—';
  const u = unit ? ` ${unit}` : '';
  if (s.exact) return `${fmtNum(s.mean * scale, kind)}${u}`;
  if (s.n < 2 || !Number.isFinite(s.ci)) return `${fmtNum(s.mean * scale, kind)}${u} (1 seed)`;
  const [m, c] = meanCiParts(s.mean * scale, s.ci * scale, kind);
  return c === '0' ? `${fmtNum(s.mean * scale, kind)}${u} (same in every run)` : `${m} ± ${c}${u}`;
}

/** The round-4 signature of `formatMeanCI` (`_digits` ignored: one rule). */
export function fmtStat(s: StatLike, unit: string, _digits = 1, scale = 1, kind: NumKind = kindOfUnit(unit)): string {
  return formatMeanCI(s, unit, scale, kind);
}

/** A single value by the same rule (3 significant figures; people 1 decimal; % whole), no CI, trailing zeros dropped. */
export const fmtNum = (v: number, kind: NumKind = 'sig') => (kind === 'people' ? atDecimals(v, 1) : kind === 'pct' || kind === 'count' ? atDecimals(v, 0) : trim(atDecimals(v, sigDecimals(v))));
