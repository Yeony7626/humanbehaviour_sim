// CSV export (spec §4 run record, §13 P6 `export.csv_matches_summary_metrics`; architecture node EXP "PNG / SVG / CSV").
// RFC 4180: comma separator, CRLF line ends, a field is quoted when it holds a comma, quote or line break.
import type { RunRecord } from '@behavior-sim/sim-core';
import type { RunSetSummary } from '../runset/aggregate';
import type { DesignModel } from '../app/design/model';
import { formatMeanCI } from '../charts/format';
import type { GazeOutput, Plan } from '@behavior-sim/sim-core';
import { bandText, exposureRows, signWalls } from '../gaze/derive';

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

/** `summary.per_space` of a run record, one row per room (wider CSV export, owner 2026-10-18 question (k)). */
export function perSpaceCsv(record: RunRecord): string {
  const cols = ['time_of_use_s', 'mean_occupancy', 'peak_occupancy', 'copresence_mean'] as const;
  return toCsv(['room', ...cols], Object.entries(record.summary.per_space).map(([room, s]) => [room, ...cols.map((c) => s[c])]));
}

/** `summary.per_role` of a run record, one row per role (owner 2026-10-18, question (k)). */
export function perRoleCsv(record: RunRecord): string {
  return toCsv(['role', 'travel_time_s_mean', 'distance_m_mean'], Object.entries(record.summary.per_role).map(([role, s]) => [role, s.travel_time_s_mean, s.distance_m_mean]));
}

/** Run-set aggregate of `summary.metrics` over N seeds: n, mean, sample sd, CI half-width t₀.₉₇₅ × sd / √n (§13 P5; question (k)). */
export function runSetCsv(s: RunSetSummary): string {
  const head = ['metric', 'n', 'mean', 'sd', 'ci95', 'seeds', 'build_hash', 'plan_hash', 'config_hash'];
  return toCsv(head, Object.entries(s.metrics).map(([k, m]) => [k, m.n, m.mean, m.sd, m.ci, s.seeds.join(' '), s.build_hash, s.plan_hash, s.config_hash]));
}

/** Design-question metrics of one plan option: per metric the per-seed values' n, mean, CI (geometry rows: exact, n = 1),
 *  and the value as the app prints it (one mean ± CI rule, R5-FIX9). */
export function designCsv(m: DesignModel): string {
  return toCsv(['question', 'metric', 'label', 'unit_display', 'kind', 'n', 'mean', 'ci95', 'values', 'seeds', 'value_display'],
    m.defs.filter((d) => m.metrics[d.key]).map((d) => {
      const s = m.metrics[d.key];
      return [d.q, d.key, d.label, d.unit, d.kind, s.n, s.mean, s.exact ? 0 : s.ci, (m.values[d.key] ?? []).join(' '), d.kind === 'geometry' ? '' : m.seeds.join(' '), formatMeanCI(s, d.unit, d.scale ?? 1)];
    }));
}

/**
 * Design metrics for a report (UX loop 1, R10c): readable column names with units, the value as the app prints it,
 * the average and range at sensible precision, a note where a number needs one ("vertical trips 0" next to a lift wait),
 * then the gaze rows when gaze was computed: the top signage walls and the most exposed desks. The exact numbers stay
 * in `designCsv` ("raw data").
 */
export function designReportCsv(m: DesignModel, gaze?: GazeOutput | null, plan?: Plan): string {
  const r3 = (v: number) => (Number.isFinite(v) ? Number(v.toPrecision(3)) : NaN);
  const trips = m.metrics.vertical_trips?.mean;
  const rows: (string | number)[][] = m.defs.filter((d) => m.metrics[d.key]).map((d) => {
    const s = m.metrics[d.key], sc = d.scale ?? 1;
    const note = d.key.startsWith('lift_wait') && trips === 0 ? 'No vertical trips were made on this plan (one level), so there is no lift wait to measure.' : d.kind === 'geometry' ? 'From the plan geometry: exact, the same every day.' : '';
    return [`Q${d.q}`, d.label, d.unit, formatMeanCI(s, d.unit, sc), r3(s.mean * sc), s.exact || !(s.n > 1) ? '' : r3(s.ci * sc), d.kind === 'geometry' ? 'plan geometry' : `${s.n} simulated day${s.n === 1 ? '' : 's'}`, note];
  });
  if (gaze && plan) {
    for (const l of gaze.levels) {
      for (const w of signWalls(l, plan).slice(0, 5)) rows.push(['Gaze', `Signage wall #${w.rank}: ${w.name}`, 'seconds looked at per m², per 100 hours of people', `${r3(w.perM2)} (best height ${bandText(w.band)})`, r3(w.perM2), '', '1 simulated day', 'Walls ranked by walkers and visitors (staff excluded).']);
      for (const e of exposureRows(l, plan).slice(0, 10)) rows.push(['Gaze', `Exposure: ${e.name}`, "minutes in passers' view, per 100 hours of people", `${r3(e.passersInView / 60)} min`, r3(e.passersInView / 60), '', '1 simulated day', `Seated neighbours in view: ${r3(e.seatedInView / 60)} min.`]);
    }
  }
  return toCsv(['Question', 'Metric', 'Unit', 'Value (as shown)', 'Average', 'Range ± (95 %)', 'Based on', 'Note'], rows);
}
