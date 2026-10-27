// Fidelity dial UI pieces (coding agent, not a gate file): stress overlay, meter table, stage helpers, staged suggest
// ranking. The gate lines live in p6-fidelity.test.ts.
import { describe, expect, it } from 'vitest';
import { configHash, resolveConfig, type PartialRunConfig } from '@behavior-sim/sim-core';
import { applyStress, STRESS, stressById, stressChip } from '../src/scenario/stress';
import { meterOf } from '../src/fidelity/meter';
import { createStageTracker, setStages } from '../src/fidelity/stages';
import { gazeSeedsFor, jobStageText, levelOfN, stageTierText } from '../src/fidelity/text';
import { bandDirection, instability, LABEL_1, LABEL_3 } from '../src/fidelity/wording';
import { suggestRunCount } from '../src/whatif/suggest/run';

const office = { preset: 'office', run: { seed: 1 } } as PartialRunConfig;

describe('stress overlay (§2.4 hook)', () => {
  it('no overlay passes the config through untouched (Standard = today)', () => {
    const c = structuredClone(office);
    expect(applyStress(c, null)).toBe(c);
  });
  it('Busy day: population_surge × 1.3 and every per_day trip rate × 1.3, its own config.hash, input not mutated', () => {
    const busy = stressById('busy-day')!;
    expect(busy).toEqual(STRESS[0]);
    const before = JSON.stringify(office);
    const s = applyStress(office, busy);
    expect(JSON.stringify(office)).toBe(before);
    const a = resolveConfig(structuredClone(office)), b = resolveConfig(structuredClone(s));
    expect(b.scenario.population_surge).toBeCloseTo(a.scenario.population_surge * 1.3, 9);
    for (const [k, v] of Object.entries(a.parameters.intermediate.per_day)) expect(b.parameters.intermediate.per_day[k as keyof typeof b.parameters.intermediate.per_day]).toBeCloseTo((v ?? 0) * 1.3, 6);
    expect(configHash(b)).not.toBe(configHash(a));
    expect(b.run.seed).toBe(a.run.seed);
    expect(stressChip(busy)).toMatch(/^stress scenario \(A\): Busy day/);
  });
});

describe('confidence meter (§11.6 table)', () => {
  it('weakest of fidelity, class and robustness', () => {
    expect(meterOf({ k: 5, target: 5, unstable: false, cls: 'sourced', robust: 'holds' })!.level).toBe('High');
    expect(meterOf({ k: 5, target: 5, unstable: false, cls: 'sourced' })!.level).toBe('Medium'); // not tested
    expect(meterOf({ k: 5, target: 5, unstable: false, cls: 'assumption', robust: 'holds' })!.level).toBe('Medium');
    expect(meterOf({ k: 3, target: 5, unstable: false, cls: 'sourced', robust: 'holds' })!.level).toBe('Low');
    expect(meterOf({ k: 10, target: 10, unstable: true, cls: 'sourced', robust: 'holds' })!.level).toBe('Low');
    const dep = meterOf({ k: 5, target: 5, unstable: false, cls: 'sourced', robust: 'depends', dependsOn: 'trip rates' })!;
    expect(dep.level).toBe('Low');
    expect(dep.text).toContain('depends on trip rates');
    expect(meterOf({ k: 1, target: 5, unstable: false, cls: 'geometry' })!.level).toBe('High');
    expect(meterOf({ k: 5, target: 5, unstable: false, cls: 'artefact' })).toBeNull();
    expect(meterOf({ k: 3, target: 5, unstable: false, cls: 'sourced' })!.text).toContain('3 of 5 days');
  });
});

describe('stage helpers', () => {
  it('stage sets: the §5 set, plus a custom N as the last stage', () => {
    expect(setStages(1)).toEqual([1]);
    expect(setStages(5)).toEqual([1, 3, 5]);
    expect(setStages(10)).toEqual([1, 3, 5, 10]);
    expect(setStages(7)).toEqual([1, 3, 5, 7]);
    expect(setStages(2)).toEqual([1, 2]);
  });
  it('tracker publishes by seed identity, several stages on one arrival', () => {
    const t = createStageTracker([4, 5, 6, 7, 8, 9, 10], setStages(7));
    expect(t.add(10)).toEqual([]);
    expect(t.add(5)).toEqual([]);
    expect(t.add(4)).toEqual([1]);
    expect(t.add(7)).toEqual([]);
    expect(t.add(6)).toEqual([3]);
    expect(t.add(9)).toEqual([]);
    expect(t.add(8)).toEqual([5, 7]);
    expect(t.reached).toBe(7);
  });
  it('words: tier line, Jobs stage, levels, gaze seeds', () => {
    expect(stageTierText(1, 5)).toBe(`${LABEL_1} · refining: 1 of 5 days`);
    expect(stageTierText(3, 5)).toBe(`${LABEL_3} · refining: 3 of 5 days`);
    expect(stageTierText(5, 5)).toBe('5 simulated days · average, range ±');
    expect(stageTierText(5, 10)).toMatch(/refining: 5 of 10 days$/);
    expect(stageTierText(1, 1)).toBe(LABEL_1);
    expect(jobStageText(3, 5)).toBe('Standard · 3 of 5 days');
    expect(jobStageText(4, 10)).toBe('Thorough · 4 of 10 days');
    expect(jobStageText(0, 7)).toBe('7 days (custom) · 0 of 7 days');
    expect([levelOfN(1), levelOfN(5), levelOfN(10), levelOfN(7)]).toEqual(['draft', 'standard', 'thorough', null]);
    expect([gazeSeedsFor(1), gazeSeedsFor(5), gazeSeedsFor(10)]).toEqual([1, 1, 5]);
  });
  it('plain direction stages (suggest / what-if scores) use the 1 person-minute band', () => {
    expect(bandDirection(59)).toBe(0);
    expect(bandDirection(-61)).toBe(-1);
    expect(instability([{ k: 1, d: bandDirection(-100) }, { k: 3, d: bandDirection(30) }, { k: 5, d: bandDirection(100) }]).unstable).toBe(false);
    expect(instability([{ k: 1, d: -1 }, { k: 3, d: 1 }]).between).toEqual([1, 3]);
  });
  it('suggest run count: Draft has no finals; default stays 3 finalists', () => {
    expect(suggestRunCount(6, [1, 2, 3, 4, 5], 1)).toEqual({ screening: 6, final: 12 });
    expect(suggestRunCount(6, [1], 1, 0)).toEqual({ screening: 6, final: 0 });
    expect(suggestRunCount(6, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 1, 3)).toEqual({ screening: 6, final: 27 });
  });
});
