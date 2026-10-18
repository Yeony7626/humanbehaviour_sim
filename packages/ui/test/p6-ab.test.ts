// @vitest-environment jsdom
// Phase 6 gate — plan A/B at the same scenario (goal doc; architecture node UI "plan A/B at same scenario"; scenario =
// run config `scenario`, spec §2.4; §13 P6). Written by the test agent (gate-author) before the build; the coding agent
// may not edit this file.
//
// API the test assumes (spec §14: `ui/src/ab/*`; assumption A, see the gate-author report):
//   abCompare(a: AbSide, b: AbSide): unknown        — exported from `src/ab/compare.ts`
//   AbSide = { config: PartialRunConfig; records: RunRecord[] }   (one plan option: its run config and its run records)
//   Accepts two sides whose configs resolve (defaults filled, resolveConfig) to the same `scenario`, whatever their plans.
//   Refuses any other pair by throwing an Error with `code === 'E_AB_SCENARIO'` whose message names the differing
//   §2.4 field. Seed pairing, build hash and the comparison output are not part of this gate line.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { configHash, resolveConfig, type PartialRunConfig, type RunRecord } from '@behavior-sim/sim-core';
import { abCompare } from '../src/ab/compare';

// Base URL held in a variable: under the jsdom environment Vite rewrites `new URL(literal, import.meta.url)` into a dev-server asset path.
const HERE = import.meta.url;
const fx = JSON.parse(readFileSync(new URL('../../../fixtures/ab/scenario-pairs.json', HERE), 'utf8'));
type Side = { plan: { id: string; hash: string }; config: PartialRunConfig; metrics: Record<string, number[]> };

/** One record per seed for a plan option; config.hash is the hash of the side's resolved config (seed left at its
 *  default, the five-seeds convention of the P5 fixture), so it changes whenever the scenario changes. */
function side(s: Side, config: PartialRunConfig = s.config) {
  const hash = configHash(resolveConfig(config));
  const records: RunRecord[] = (fx.seeds as number[]).map((seed, i) => {
    const r: RunRecord = structuredClone(fx.base_record);
    r.seed = seed;
    r.run_id = `${fx.base_record.run_id}-${s.plan.id}-${seed}`;
    r.plan = { ...s.plan };
    r.config = { hash };
    r.summary.metrics = Object.fromEntries(Object.entries(s.metrics).map(([k, v]) => [k, v[i]]));
    return r;
  });
  return { config: structuredClone(config), records };
}

describe('P6 A/B', () => {
  it('ab.requires_same_scenario', () => {
    const a = fx.a as Side, b = fx.b as Side;
    // Fixture sanity: the two configs are written differently but resolve to the same scenario (hand calc in meta).
    expect(resolveConfig(b.config).scenario).toEqual(resolveConfig(a.config).scenario);
    expect(a.plan.hash).not.toBe(b.plan.hash);

    // Same scenario, different plans: accepted.
    expect(() => abCompare(side(a), side(b)), 'different plans at the same scenario are accepted').not.toThrow();

    // One §2.4 field changed on side B: refused, field named.
    for (const m of fx.mutations as { field: string; value: unknown }[]) {
      const cfg: PartialRunConfig = structuredClone(b.config);
      (cfg.scenario as Record<string, unknown>)[m.field] = structuredClone(m.value);
      expect(resolveConfig(cfg).scenario, `fixture: mutation ${m.field} changes the resolved scenario`).not.toEqual(resolveConfig(a.config).scenario);
      for (const [label, x, y] of [['B changed', side(a), side(b, cfg)], ['A changed', side(b, cfg), side(a)]] as const) {
        let err: unknown;
        try { abCompare(x, y); } catch (e) { err = e; }
        expect(err, `${m.field} (${label}): A/B at different scenarios refused`).toBeInstanceOf(Error);
        expect((err as { code?: string }).code, `${m.field} (${label}): error code`).toBe(fx.meta.error_code);
        expect((err as Error).message, `${m.field} (${label}): field named in the message`).toContain(m.field);
      }
    }
  });
});
