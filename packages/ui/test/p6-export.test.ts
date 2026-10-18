// @vitest-environment jsdom
// Phase 6 gate — CSV export (spec §4 run record summary.metrics, §13 P6; architecture node EXP "Export · PNG / SVG / CSV").
// Written by the test agent (gate-author) before the build; the coding agent may not edit this file.
//
// API the test assumes (spec §14: `ui/src/export/*`; assumption A, see the gate-author report):
//   summaryCsv(record: RunRecord): string   — exported from `src/export/csv.ts`
//   RFC 4180 CSV (comma separator, optional double-quote quoting, LF or CRLF line ends). The first line is a header that
//   contains a `metric` and a `value` column (any position; further columns allowed). One data row per key of
//   record.summary.metrics and no other rows; `value` reads back with Number() to exactly the record's value
//   (an empty cell is accepted only for NaN).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSim, loadPlan, type PartialRunConfig, type Plan, type RunRecord } from '@behavior-sim/sim-core';
import { summaryCsv } from '../src/export/csv';

// Base URL held in a variable: under the jsdom environment Vite rewrites `new URL(literal, import.meta.url)` into a dev-server asset path.
const HERE = import.meta.url;
const fx = JSON.parse(readFileSync(new URL('../../../fixtures/export/summary-metrics.json', HERE), 'utf8'));
const office = JSON.parse(readFileSync(new URL('../../../fixtures/plans/office-floor.json', HERE), 'utf8'));

/** Minimal RFC 4180 reader (test-side parsing of the export, not behaviour under test). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0] === '')); // blank lines
}

/** Checks one record's CSV against its summary.metrics; returns the number of data rows. */
function check(record: RunRecord, label: string): number {
  const csv = summaryCsv(record);
  expect(typeof csv, `${label}: summaryCsv returns text`).toBe('string');
  const [header, ...rows] = parseCsv(csv);
  expect(header, `${label}: header row`).toBeDefined();
  const mi = header.indexOf('metric'), vi = header.indexOf('value');
  expect(mi, `${label}: header has a 'metric' column (${header.join(',')})`).toBeGreaterThanOrEqual(0);
  expect(vi, `${label}: header has a 'value' column (${header.join(',')})`).toBeGreaterThanOrEqual(0);
  const metrics = record.summary.metrics;
  const names = rows.map((r) => r[mi]);
  expect(new Set(names).size, `${label}: no metric row repeated`).toBe(names.length);
  expect([...names].sort(), `${label}: metric rows = summary.metrics keys`).toEqual(Object.keys(metrics).sort());
  for (const r of rows) {
    const key = r[mi], want = metrics[key], cell = r[vi] ?? '';
    const ok = Object.is(Number(cell), want) || (Number.isNaN(want) && cell === '');
    expect(ok, `${label}: ${key} exported as '${cell}', summary.metrics has ${want}`).toBe(true);
  }
  return rows.length;
}

describe('P6 export', () => {
  it('export.csv_matches_summary_metrics', { timeout: 60_000 }, () => {
    // 1. Hand-made record (fixtures/export/summary-metrics.json): values any rounding would break.
    expect(check(fx.record as RunRecord, 'fixture record'), 'fixture rows (hand calc)').toBe(fx.meta.rows);

    // 2. A record produced by the built core (whatever summary.metrics keys the build emits, NaN included).
    const config: PartialRunConfig = {
      run: { seed: 42, duration_s: 150, walk_cell_m: 0.25, snapshot_every_s: 60, snapshot_offset_s: 30 },
      population: {
        actors: [
          { arrive_s: 0, agenda: [{ target: 'L01-work-t0', dwell_s: 40 }, { level: 'L01', point: [27.5, 3], dwell_s: 10 }] },
          { arrive_s: 5, role: 'visitor', agenda: [{ target: 'L00-counter', dwell_s: 30 }, { target: 'L01-office-t0', dwell_s: 60 }] },
        ],
      },
    };
    const sim = createSim(loadPlan(office) as Plan, config, { run_id: 'p6-export' });
    while (!sim.done) sim.step();
    const rec = sim.runRecord();
    expect(Object.keys(rec.summary.metrics).length, 'the built core emits summary.metrics').toBeGreaterThan(0);
    check(rec, 'core run record');
  });
});
