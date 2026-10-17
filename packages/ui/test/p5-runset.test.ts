// Phase 5 gate — run set (spec §4 run-set rule, §13 P5). `ui/src/runset/aggregate.ts` (§14) aggregates run records
// (contract 4) over seeds; the IndexedDB store (`db.ts`) is not exercised here (the ui vitest environment is Node).
// Written by the test agent (gate-author) before the build; the coding agent may not edit this file.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RunRecord } from '@behavior-sim/sim-core';
import { aggregate } from '../src/runset/aggregate';

const f = JSON.parse(readFileSync(new URL('../../../fixtures/runsets/five-seeds.json', import.meta.url), 'utf8'));

/** Five records that differ only in seed, run_id and summary.metrics values (fixtures/runsets/five-seeds.json). */
const records = (): RunRecord[] =>
  (f.seeds as number[]).map((seed, i) => {
    const r: RunRecord = structuredClone(f.base);
    r.seed = seed;
    r.run_id = `${f.base.run_id}-${seed}`;
    r.summary.metrics = Object.fromEntries(Object.entries(f.metrics as Record<string, number[]>).map(([k, v]) => [k, v[i]]));
    return r;
  });

describe('P5 run set', () => {
  it('runset.refuses_mismatched_build_hash', () => {
    expect(() => aggregate(records()), 'records differing only in seed are accepted').not.toThrow();
    const mutations: [string, (r: RunRecord) => void][] = [
      ['build_hash', (r) => { r.build_hash = 'build-hash-b'; }],
      ['plan.hash', (r) => { r.plan.hash = 'plan-hash-b'; }],
      ['config.hash', (r) => { r.config.hash = 'config-hash-b'; }],
    ];
    for (const [field, mutate] of mutations) {
      const rs = records();
      mutate(rs[3]);
      let err: unknown;
      try { aggregate(rs); } catch (e) { err = e; }
      expect(err, `${field} mismatch refused`).toBeInstanceOf(Error);
      expect((err as { code?: string }).code, `${field} error code`).toBe('E_RUNSET_MISMATCH');
      expect((err as Error).message, `${field} named in the message`).toContain(field);
    }
  });

  it('runset.mean_ci_over_n_seeds', () => {
    // N = 5; mean, sample sd (N − 1) and CI half-width = t₀.₉₇₅(df 4) × s / √N per summary.metrics key (hand calc in fixture).
    const s = aggregate(records());
    expect(s.n).toBe(5);
    expect([...s.seeds].sort((a, b) => a - b)).toEqual(f.seeds);
    const tol = f.meta.tolerance;
    for (const [key, e] of Object.entries(f.meta.expected as Record<string, { n: number; mean: number; sd: number; ci: number }>)) {
      const m = s.metrics[key];
      expect(m, `metric ${key} aggregated`).toBeDefined();
      expect(m.n, `${key} n`).toBe(e.n);
      expect(Math.abs(m.mean - e.mean), `${key} mean ${m.mean}`).toBeLessThanOrEqual(tol.mean_abs);
      expect(Math.abs(m.sd - e.sd), `${key} sd ${m.sd}`).toBeLessThanOrEqual(tol.sd_abs);
      expect(Math.abs(m.ci - e.ci) / e.ci, `${key} ci ${m.ci}`).toBeLessThanOrEqual(tol.ci_rel);
    }
  });
});
