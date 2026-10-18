// Builder's own tests (not a gate file): the A/B build rules beyond the §13 line (decisions.md 2026-10-17 "A/B pairing"):
// same seed list and build_hash on both sides, same preset (owner question (i), A), and E_AB_SCENARIO always first.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PartialRunConfig, RunRecord } from '@behavior-sim/sim-core';
import { abCompare, type AbSide } from '../src/ab/compare';
import { perSpaceCsv, summaryCsv } from '../src/export/csv';

const HERE = import.meta.url;
const fx = JSON.parse(readFileSync(new URL('../../../fixtures/ab/scenario-pairs.json', HERE), 'utf8'));

function side(planHash: string, seeds: number[], build = 'b1', config: PartialRunConfig = fx.a.config, metrics = [0.2, 0.3, 0.4]): AbSide {
  return {
    config,
    records: seeds.map((seed, i) => {
      const r: RunRecord = structuredClone(fx.base_record);
      r.seed = seed; r.build_hash = build; r.plan = { id: planHash, hash: planHash }; r.config = { hash: 'cfg' };
      r.summary.metrics = { copresence_share: metrics[i % metrics.length] };
      return r;
    }),
  };
}
const codeOf = (f: () => unknown) => { try { f(); return null; } catch (e) { return (e as { code?: string }).code ?? 'no code'; } };

describe('A/B build rules', () => {
  it('accepts paired runs and reports per-side mean and delta', () => {
    const r = abCompare(side('pa', [1, 2, 3]), side('pb', [3, 2, 1], 'b1', fx.b.config, [0.3, 0.4, 0.5]));
    expect(r.seeds).toEqual([1, 2, 3]);
    expect(r.metrics.copresence_share.a.mean).toBeCloseTo(0.3, 12);
    expect(r.metrics.copresence_share.b.mean).toBeCloseTo(0.4, 12);
    expect(r.metrics.copresence_share.delta).toBeCloseTo(0.1, 12);
  });
  it('refuses different seed lists or builds (E_AB_PAIRING)', () => {
    expect(codeOf(() => abCompare(side('pa', [1, 2, 3]), side('pb', [1, 2, 4])))).toBe('E_AB_PAIRING');
    expect(codeOf(() => abCompare(side('pa', [1, 2]), side('pb', [1, 2], 'b2')))).toBe('E_AB_PAIRING');
  });
  it('refuses different presets (E_AB_PRESET)', () => {
    expect(codeOf(() => abCompare(side('pa', [1]), side('pb', [1], 'b1', { ...fx.b.config, preset: 'residential' })))).toBe('E_AB_PRESET');
  });
  it('a scenario difference is reported as E_AB_SCENARIO even when seeds and build also differ', () => {
    const cfg = structuredClone(fx.b.config); cfg.scenario.day_type = 'sunday';
    expect(codeOf(() => abCompare(side('pa', [1, 2]), side('pb', [7], 'other-build', cfg)))).toBe('E_AB_SCENARIO');
  });
});

describe('CSV export', () => {
  it('quotes fields and writes -0 and NaN round-trip safely', () => {
    const r: RunRecord = structuredClone(fx.base_record);
    r.summary.metrics = { 'a,b': -0, 'q"x': NaN, plain: 1e-300 };
    r.summary.per_space = { 'room,1': { time_of_use_s: 1, mean_occupancy: 0.1 + 0.2, peak_occupancy: 2, copresence_mean: 0 } };
    expect(summaryCsv(r)).toBe('metric,value\r\n"a,b",-0\r\n"q""x",\r\nplain,1e-300\r\n');
    expect(perSpaceCsv(r)).toBe('room,time_of_use_s,mean_occupancy,peak_occupancy,copresence_mean\r\n"room,1",1,0.30000000000000004,2,0\r\n');
  });
});
