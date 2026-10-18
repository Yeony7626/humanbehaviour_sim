// CSV export (spec §4 run record, §13 P6 `export.csv_matches_summary_metrics`; architecture node EXP "PNG / SVG / CSV").
// RFC 4180: comma separator, CRLF line ends, a field is quoted when it holds a comma, quote or line break.
import type { RunRecord } from '@behavior-sim/sim-core';

/** One RFC 4180 field. */
export function csvField(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** A number written so that `Number(cell)` gives it back exactly: shortest round-trip form, −0 kept, NaN = empty cell. */
export function csvNumber(v: number): string {
  if (Number.isNaN(v)) return '';
  if (Object.is(v, -0)) return '-0';
  return String(v);
}

export function toCsv(header: string[], rows: (string | number)[][]): string {
  const line = (r: (string | number)[]) => r.map((c) => (typeof c === 'number' ? csvNumber(c) : csvField(c))).join(',');
  return [line(header), ...rows.map(line)].join('\r\n') + '\r\n';
}

/** `summary.metrics` of a run record: header `metric,value`, one row per key, values exact (the P6 minimum, decisions.md). */
export function summaryCsv(record: RunRecord): string {
  return toCsv(['metric', 'value'], Object.entries(record.summary.metrics).map(([k, v]) => [k, v]));
}

/** `summary.per_space` of a run record, one row per room (beyond the P6 minimum; scope is owner question (k), A). */
export function perSpaceCsv(record: RunRecord): string {
  const cols = ['time_of_use_s', 'mean_occupancy', 'peak_occupancy', 'copresence_mean'] as const;
  return toCsv(['room', ...cols], Object.entries(record.summary.per_space).map(([room, s]) => [room, ...cols.map((c) => s[c])]));
}
