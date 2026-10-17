// Carry-over (decisions.md 2026-10-17, Phase 4 row): the worker's `snapshot` reply sends Float32 copies of the core's
// Float64 accumulators (contract 3 wire format), one buffer per accumulator and level, values equal to Float32Array.from(core).
// Runs the adapter in-process with an injected transport; the core sim is driven the same way for comparison.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSim, loadPlan, type FromWorker, type PartialRunConfig, type Plan, type ToWorker } from '@behavior-sim/sim-core';
import { attachSim } from '../src/worker/simWorker';

const raw = JSON.parse(readFileSync(new URL('../../../fixtures/plans/office-floor.json', import.meta.url), 'utf8'));
const config: PartialRunConfig = {
  run: { seed: 5, duration_s: 300, walk_cell_m: 0.25, snapshot_every_s: 60, snapshot_offset_s: 30 },
  population: {
    actors: [
      { role: 'staff', arrive_s: 0, agenda: [{ target: 'L00-counter', posture: 'standing' }], depart: false },
      { arrive_s: 0, agenda: [{ target: 'L01-work-t0', dwell_s: 60 }], depart: true },
      { arrive_s: 2, role: 'visitor', agenda: [{ target: 'L00-counter' }, { level: 'L00', point: [5, 8], dwell_s: 10 }] },
    ],
  },
};

describe('P4 worker wire', () => {
  it('worker.snapshot_accumulators_are_float32_copies', () => {
    const out: FromWorker[] = [];
    let handler: (m: ToWorker) => void = () => {};
    attachSim({ post: (m) => out.push(m), onMessage: (cb) => { handler = cb; }, now: () => 0, schedule: () => 0, cancel: () => {} });
    handler({ type: 'init', runId: 'w', plan: raw, config });
    handler({ type: 'step', runId: 'w', n: 2000 });
    handler({ type: 'snapshot', runId: 'w', which: ['dwell', 'flow', 'density'] });
    const acc = out.find((m) => m.type === 'accumulators');
    if (!acc || acc.type !== 'accumulators') throw new Error('no accumulators reply');

    const core = createSim(loadPlan(raw) as Plan, config);
    core.step(2000);
    for (const which of ['dwell', 'flow', 'density'] as const) {
      core.accumulators[which].forEach((b, li) => {
        const got = acc.buffers[`${which}:${core.levels[li].id}`];
        expect(got).toBeInstanceOf(Float32Array);
        expect(b).toBeInstanceOf(Float64Array);
        expect(Buffer.compare(Buffer.from(got.buffer), Buffer.from(Float32Array.from(b).buffer))).toBe(0);
      });
      expect(acc.buffers[`${which}:L00`].some((v) => v > 0)).toBe(true);
    }
    // Snapshot ticks carry the P4 queue lengths.
    const snap = out.find((m) => m.type === 'snapshot');
    expect(snap && snap.type === 'snapshot' && snap.queues && 'sp-reception' in snap.queues).toBe(true);
  });
});
