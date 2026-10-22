// Instant geometry answers and the 1-seed quick look (owner decision 2026-10-20). Not a gate file.
import { describe, expect, it } from 'vitest';
import { loadPlan, resolveConfig, type Plan } from '@behavior-sim/sim-core';
import { SCENES } from '../src/app/scenes';
import { computeDesign } from '../src/app/design/designWorker';
import { buildModel } from '../src/app/design/model';
import { answerOf, findings } from '../src/app/design/findings';
import { fullLabel, GEOMETRY_LABEL, QUICK_LABEL, tierLabel, updatedToast, waitingText, WAITING } from '../src/app/design/stage';
import { provisionalVerdict, questionTally, rowVerdict, shownVerdict, summaryLines, type Row } from '../src/ab/scorecard';
import type { MetricDef } from '../src/app/design/model';

describe('instant geometry tier (no simulation)', () => {
  it('a zero-run model of ARCH540 A gives only plan-geometry numbers and findings', { timeout: 120_000 }, () => {
    const scene = SCENES.find((s) => s.id === 'arch540-a')!;
    const plan = loadPlan(scene.plan) as Plan, cfg = resolveConfig(scene.config);
    const d = computeDesign(scene.plan, scene.config, []);
    expect(d.runs).toEqual([]);
    const m = buildModel(plan, cfg, d.static, [], []);
    expect(m.n).toBe(0);
    // Every number in hand is a geometry one; every behaviour row waits.
    const kinds = new Map(m.defs.map((x) => [x.key, x.kind]));
    for (const k of Object.keys(m.metrics)) expect(kinds.get(k)).toBe('geometry');
    for (const k of ['core_walk_mean_s', 'egress_max_m', 'egress_over_sprinklered']) expect(Number.isFinite(m.metrics[k]?.mean)).toBe(true);
    expect(m.static.amenity.length).toBeGreaterThan(0);
    expect(m.crowd).toEqual([]);
    expect(m.elements).toEqual([]);
    const fs = findings(m);
    for (const f of fs) expect(f.certainty).toBe('geometry');
    // Q1 leads with metres to an exit-stair door against the code limit; Q3 with the walk to an amenity.
    const a1 = answerOf(m, 1, fs);
    expect(a1?.found).toMatch(/exit-stair door/);
    const a3 = answerOf(m, 3, fs, m.static.amenity[0].tag);
    expect(a3?.found).toMatch(/reaches the nearest|walk/);
    expect(a3?.found).not.toMatch(/NaN/);
  });
});

describe('quick-look labels and provisional verdicts', () => {
  it('labels say where the numbers come from', () => {
    expect(GEOMETRY_LABEL).toBe('from the plan geometry (no simulation needed)');
    expect(QUICK_LABEL).toBe('Quick look · 1 simulated day · no ± yet');
    expect(fullLabel(5)).toBe('5 simulated days · average, range ±'); // UX loop 1 (R6a): plain words
    expect(tierLabel('quick', 5)).toBe(QUICK_LABEL);
    expect(updatedToast(5)).toMatch(/^Updated with 5 simulated days/); // UX loop 1 (R6a)
    expect(waitingText(null, true)).toBe(WAITING);
    expect(waitingText(0.34, true)).toBe('waiting for simulation (quick look 34 %)');
  });

  const def = (better?: 'lower' | 'higher'): MetricDef => ({ key: 'queue_wait_mean_s', q: 2, label: 'Queue wait (mean of waits)', unit: 's', kind: 'run', better, window: 'whole run' });
  const one = (mean: number, material = true): Row['d'] => ({ mean, ci: NaN, rel: mean / 10, clear: false, verdict: 'single seed', material });

  it('one paired day: no verdict by default, a provisional direction in the quick look', () => {
    const lower = { def: def('lower'), better: null, d: one(-3) };
    expect(rowVerdict(lower)).toBe('none');
    expect(provisionalVerdict(lower)).toBe('better');
    expect(shownVerdict(lower)).toBe('none');
    expect(shownVerdict(lower, true)).toBe('better');
    expect(provisionalVerdict({ def: def('lower'), better: null, d: one(3) })).toBe('worse');
    expect(provisionalVerdict({ def: def('higher'), better: null, d: one(3) })).toBe('better');
    // Inside the materiality band: ≈ same, still provisional.
    expect(provisionalVerdict({ def: def('lower'), better: null, d: one(-0.2, false) })).toBe('same');
    // No direction: stays without a verdict.
    expect(provisionalVerdict({ def: def(), better: null, d: one(3) })).toBeNull();
    // A real (N-seed) verdict is never overridden.
    const clear = { def: def('lower'), better: true, d: { mean: -3, ci: 1, rel: -0.3, clear: true, verdict: 'clear difference' as const, material: true } };
    expect(provisionalVerdict(clear)).toBeNull();
    expect(shownVerdict(clear, true)).toBe('better');
  });

  it('tally and summary count provisional rows only in the quick look, and say so', () => {
    const row: Row = { key: 'queue_wait_mean_s', def: def('lower'), label: 'Queue wait', unit: 's', sa: { n: 1, mean: 10, sd: 0, ci: NaN, exact: false }, sb: { n: 1, mean: 4, sd: 0, ci: NaN, exact: false }, d: one(-6), better: null };
    expect(questionTally([row], 2)).toEqual({ better: 0, worse: 0, same: 0 });
    expect(questionTally([row], 2, true)).toEqual({ better: 1, worse: 0, same: 0 });
    expect(summaryLines([row])).toEqual([]);
    expect(summaryLines([row], 3, true)[0]).toMatch(/B better \(provisional, 1 day\)/);
  });
});
