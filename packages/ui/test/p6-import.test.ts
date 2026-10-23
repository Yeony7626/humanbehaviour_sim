// P6 step-1 gate: plan import (spec §13 P6 "Thresholds, grade levels, exits, counting lines, import", owner 2026-10-22,
// D1–D10, step 1: import.round_trip_and_errors; contract §11.3 "Import entry", §1.3 rule 12 (rawPlan = the stated file),
// §2.6 canonical JSON).
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/thresholds/*`.
//
// API assumed (`packages/ui/src/import/importPlan.ts`, the non-React core of the "Open plan…" entry; recorded in the
// gate-author report):
//   createPlanStore(): { readonly current: OpenPlan | null; open(text: string): ImportResult }
//     — open() parses the file text (failure → one E_JSON error with 1-based `line` and `column`), then `loadPlan`;
//       on success `current` becomes the new plan, on any error `current` is left exactly as it was (same object).
//   OpenPlan = { plan: Plan; rawPlan: unknown; hash: string }   (rawPlan = the parsed file, hash = plan.hash)
//   ImportResult = { ok: true; plan: Plan; rawPlan: unknown; hash: string; warnings: string[] }
//                | { ok: false; errors: { code: string; path: string; message: string; line?: number; column?: number }[] }
//     — `path` = `<array>/<id>` or `<array>/<id>.<field>` (§11.3 "code · <array>/<id>.<field> · message").
//   exportPlanJson(rawPlan: unknown): string — "Export plan.json": the stated file as canonical JSON (§2.6).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonicalJson, hashOf, loadPlan, type Plan } from '@behavior-sim/sim-core';
import { createPlanStore, exportPlanJson } from '../src/import/importPlan';

const FX = new URL('../../../fixtures/', import.meta.url);
const text = (rel: string) => readFileSync(new URL(rel, FX), 'utf8');

describe('P6 step 1: plan import (spec §13 P6)', () => {
  it('import.round_trip_and_errors', () => {
    // Every loadable fixtures/plans/*.json and every valid fixtures/thresholds/*.json plan file.
    const plans = readdirSync(new URL('plans/', FX)).filter((f) => f.endsWith('.json')).sort().map((f) => `plans/${f}`)
      .filter((rel) => !Array.isArray(loadPlan(JSON.parse(text(rel)))));
    expect(plans.length, 'loadable fixtures/plans (all but no-entrance)').toBeGreaterThanOrEqual(11);
    const thresholdPlans = readdirSync(new URL('thresholds/', FX)).filter((f) => f.endsWith('.json')).sort().map((f) => `thresholds/${f}`)
      .filter((rel) => 'schema_version' in JSON.parse(text(rel)));
    expect(thresholdPlans).toEqual(['thresholds/steps-ramp.json', 'thresholds/two-grade.json']);
    for (const rel of [...plans, ...thresholdPlans]) {
      const t = text(rel), parsed = JSON.parse(t);
      const direct = loadPlan(structuredClone(parsed));
      expect(Array.isArray(direct), `${rel}: loadPlan of the file`).toBe(false);
      const hash = hashOf(direct as Plan);
      const store = createPlanStore();
      const r = store.open(t);
      expect(r.ok, `${rel}: opens (${r.ok ? '' : r.errors.map((e) => `${e.code} ${e.path}`).join('; ')})`).toBe(true);
      if (!r.ok) continue;
      expect(r.hash, `${rel}: plan.hash = loadPlan of the file`).toBe(hash);
      expect(hashOf(r.plan), `${rel}: the opened plan hashes as loadPlan of the file`).toBe(hash);
      expect(r.rawPlan, `${rel}: rawPlan = the parsed file`).toEqual(parsed);
      expect(store.current?.hash, `${rel}: now the open plan`).toBe(hash);
      expect(store.current?.rawPlan).toEqual(parsed);
      // Export → reload: same plan.hash (and the export is the stated file as canonical JSON).
      const out = exportPlanJson(store.current!.rawPlan);
      expect(out, `${rel}: exported plan.json = canonical JSON of the stated file`).toBe(canonicalJson(parsed));
      const again = loadPlan(JSON.parse(out));
      expect(Array.isArray(again) ? again : hashOf(again), `${rel}: exported file reloads to the same plan.hash`).toBe(hash);
      const r2 = createPlanStore().open(out);
      expect(r2.ok && r2.hash, `${rel}: exported file re-imported`).toBe(hash);
    }

    // Each import-errors file shows exactly its codes, with entity paths (E_JSON with line and column), and the open plan
    // does not change.
    const manifest = JSON.parse(text('thresholds/import-errors.json')).files;
    const files = readdirSync(new URL('thresholds/import-errors/', FX)).sort();
    expect(files, 'every import-errors file has an expected result').toEqual(Object.keys(manifest).sort());
    const store = createPlanStore();
    const first = store.open(text('plans/office-floor.json'));
    expect(first.ok).toBe(true);
    const before = store.current!, beforeJson = canonicalJson(before.rawPlan), beforeHash = before.hash;
    for (const f of files) {
      const want = manifest[f], r = store.open(text(`thresholds/import-errors/${f}`));
      expect(r.ok, `${f}: refused`).toBe(false);
      if (r.ok) continue;
      expect([...new Set(r.errors.map((e) => e.code))].sort(), `${f}: codes shown [${r.errors.map((e) => `${e.code} ${e.path} ${e.message}`).join(' | ')}]`).toEqual([...want.codes].sort());
      for (const e of r.errors) {
        expect(typeof e.message === 'string' && e.message.length > 0, `${f}: ${e.code} has a message`).toBe(true);
        if (e.code === 'E_JSON') {
          expect([e.line, e.column], `${f}: E_JSON line and column`).toEqual([want.line, want.column]);
          continue;
        }
        const p = want.paths?.[e.code];
        expect(p, `${f}: ${e.code} expected`).toBeDefined();
        expect(e.path === p.entity || e.path === `${p.entity}.${p.field}`, `${f}: ${e.code} path "${e.path}" names ${p.entity}${p.field ? ` (.${p.field})` : ''}`).toBe(true);
      }
      expect(store.current, `${f}: the open plan stays the same object`).toBe(before);
      expect(canonicalJson(store.current!.rawPlan), `${f}: the open plan's stated file is unchanged`).toBe(beforeJson);
      expect(store.current!.hash, `${f}: the open plan's hash is unchanged`).toBe(beforeHash);
    }
  });
});
