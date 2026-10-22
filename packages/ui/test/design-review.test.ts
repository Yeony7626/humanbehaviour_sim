// Coding-agent tests (not a gate file), P6 rework: the design pipeline end to end on real runs (sim-core in-process,
// same code the workers run), paired A/B deltas, threshold sources, the headless worker event stream and the new CSVs.
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import { createSim, loadPlan, resolveConfig, type FromWorker, type PartialRunConfig, type Plan, type RunRecord } from '@behavior-sim/sim-core';
import { computeDesign } from '../src/app/design/designWorker';
import { buildModel } from '../src/app/design/model';
import { findings } from '../src/app/design/findings';
import { pairedDelta, statOf, fmtStat } from '../src/app/design/stats';
import { THRESHOLDS } from '../src/app/design/thresholds';
import { aggregate } from '../src/runset/aggregate';
import { designCsv, perRoleCsv, runSetCsv } from '../src/export/csv';

const raw = (name: string) => JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${name}.json`, import.meta.url), 'utf8'));
const cfg = (seed: number): PartialRunConfig => ({ preset: 'office', run: { seed, walk_cell_m: 0.25, duration_s: 3 * 3600, headless: true }, occupancy: { k_meas: { default: 1, peak: 1 } } });

function runSet(planName: string, seeds: number[]) {
  const json = raw(planName), plan = loadPlan(json) as Plan;
  const runs = seeds.map((s) => { const sim = createSim(plan, cfg(s)); sim.step(sim.total_steps); return { record: sim.runRecord(), events: [...sim.events] }; });
  const d = computeDesign(json, cfg(seeds[0]), runs);
  return { plan, runs, model: buildModel(plan, resolveConfig(cfg(seeds[0])), d.static, d.runs, runs.map((r) => r.record)) };
}

describe('design review', () => {
  it('design.model_multi_seed_and_findings', () => {
    const { model, runs } = runSet('office-floor', [1, 2, 3]);
    expect(model.n).toBe(3);
    // Records of one config over 3 seeds now form one run set (config.hash leaves the seed out, spec §2.6).
    const s = aggregate(runs.map((r) => r.record));
    expect(s.seeds).toEqual([1, 2, 3]);
    // Geometry rows are exact; run rows carry a CI over the 3 seeds.
    expect(model.metrics.core_walk_mean_s.exact).toBe(true);
    expect(model.metrics.core_walk_mean_s.mean).toBeCloseTo(model.static.core.levels[0].core_s.mean, 9);
    expect(model.metrics.queue_delay_total_ps.n).toBe(3);
    expect(Number.isFinite(model.metrics.queue_delay_total_ps.ci)).toBe(true);
    const fs = findings(model);
    // office-floor: every desk is on L01 at the −x end, the stair/lifts at the +x end; the café is on L00.
    expect(fs.some((f) => f.id === 'core-cross-L01')).toBe(true);
    expect(fs.some((f) => f.id === 'amenity-level-cafe-kitchen')).toBe(true);
    for (const f of fs) for (const k of f.thresholds) expect(THRESHOLDS[k].source).toMatch(/^(A|spec|decisions)/);
    expect(fs.map((f) => f.severity)).toEqual([...fs.map((f) => f.severity)].sort((a, b) => b - a));
    const csv = designCsv(model).split('\r\n');
    expect(csv[0]).toBe('question,metric,label,unit_display,kind,n,mean,ci95,values,seeds,value_display'); // R5-FIX9: + the printed value
    expect(csv.some((l) => l.startsWith('1,core_walk_mean_s,'))).toBe(true);
  }, 120_000);

  it('design.ab_cafe_moved_shortens_cafe_walk', () => {
    const a = runSet('office-floor', [1, 2]).model, b = runSet('office-floor-cafe-moved', [1, 2]).model;
    const d = pairedDelta(a.values['amenity_cafe-kitchen_mean_s'], b.values['amenity_cafe-kitchen_mean_s'], true);
    expect(d.verdict).toBe('geometry: exact');
    expect(d.mean).toBeLessThan(-30); // café on the desk floor: ≈ 50 s → 11 s
    expect(d.clear).toBe(true);
  }, 120_000);

  it('stats.paired_delta_ci', () => {
    // Δ = [1, 2, 3] ⇒ mean 2, sd 1, CI = t(0.975, 2) / √3 = 4.3026527 / 1.7320508 = 2.48 > 2 ⇒ within noise.
    const d = pairedDelta([10, 10, 10], [11, 12, 13]);
    expect(d.mean).toBe(2);
    expect(d.ci).toBeCloseTo(4.3026527 / Math.sqrt(3), 6);
    expect(d.verdict).toBe('within noise');
    // Δ = [1.9, 2, 2.1] ⇒ sd 0.1, CI 0.248 ⇒ clear.
    expect(pairedDelta([10, 10, 10], [11.9, 12, 12.1]).verdict).toBe('clear difference');
    expect(pairedDelta([10, 12, 11], [11, 11, 11]).verdict).toBe('within noise');
    expect(pairedDelta([1], [2]).verdict).toBe('single seed');
    expect(fmtStat(statOf([5]), 's')).toBe('5 s (1 day)'); // UX loop 1 (R6a)
  });

  it('worker.headless_posts_events', async () => {
    const w = new Worker(new URL('./simWorkerNode.ts', import.meta.url), { execArgv: ['--import', new URL('./ts-register.mjs', import.meta.url).href] });
    const msgs: FromWorker[] = [];
    const done = new Promise<RunRecord>((resolve) => w.on('message', (m: FromWorker) => { msgs.push(m); if (m.type === 'done') resolve(m.runRecord); }));
    const json = raw('office-floor');
    w.postMessage({ type: 'init', runId: 'h', plan: json, config: { preset: 'office', run: { seed: 1, walk_cell_m: 0.25, duration_s: 1800, headless: true } } });
    w.postMessage({ type: 'step', runId: 'h', n: 18001 });
    await done;
    await w.terminate();
    const events = msgs.flatMap((m) => (m.type === 'events' ? m.records : []));
    const sim = createSim(loadPlan(json) as Plan, { preset: 'office', run: { seed: 1, walk_cell_m: 0.25, duration_s: 1800, headless: true } });
    sim.step(sim.total_steps);
    expect(msgs.some((m) => m.type === 'frames')).toBe(false);
    expect(JSON.stringify(events)).toBe(JSON.stringify(sim.events));
  }, 120_000);

  it('csv.per_role_and_run_set', () => {
    const rec = (seed: number, v: number): RunRecord => ({
      record_version: '1.0', run_id: `r${seed}`, plan: { id: 'p', hash: 'h' }, config: { hash: 'c' }, seed, build_hash: 'b', engine: 'e', duration_s: 1, steps: 1,
      headless: true, event_manager: 'v1', levels_in_run: [], population: { generated: 0, arrived: 0, departed: 0 },
      summary: { metrics: { m: v }, per_space: {}, per_role: { occupant: { travel_time_s_mean: 12.5, distance_m_mean: 3 } } }, warnings: [],
    });
    expect(perRoleCsv(rec(1, 1))).toBe('role,travel_time_s_mean,distance_m_mean\r\noccupant,12.5,3\r\n');
    const lines = runSetCsv(aggregate([rec(1, 1), rec(2, 3)])).split('\r\n');
    expect(lines[0]).toBe('metric,n,mean,sd,ci95,seeds,build_hash,plan_hash,config_hash');
    expect(lines[1].startsWith('m,2,2,1.4142135623730951,')).toBe(true);
  });
});
