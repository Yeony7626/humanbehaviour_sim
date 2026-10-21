// Gaze message of the sim worker (spec §3 `gaze`, §11.1; owner 2026-10-20). Coding-agent test, not a gate file: the
// worker's read-only observer gives the same bytes as the gate's direct method (createSim + gazeSamples + observe at
// every frame tick), posts once after `done` only when `gaze.enabled`, and changes no byte of the event log.
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import { createGaze, createSim, encodeGaze, gazeSamples, loadPlan, type EventRecord, type FromWorker, type GazeOutput, type PartialRunConfig, type Plan } from '@behavior-sim/sim-core';
import { createClient } from '../src/worker/workerClient';

const raw = JSON.parse(readFileSync(new URL('../../../fixtures/plans/office-floor.json', import.meta.url), 'utf8'));
const cfg = (gaze: boolean): PartialRunConfig => ({
  preset: 'office',
  run: { seed: 1, walk_cell_m: 0.25, record_every_steps: 5 },
  scenario: { window: { start_s: 9 * 3600, end_s: 9 * 3600 + 900 } },
  occupancy: { k_meas: { default: 1, peak: 1 }, k_user: raw.meta.p3.k_user },
  ...(gaze ? { gaze: { enabled: true } } : {}),
});
const ENV = { build_hash: 'gaze-test', engine: 'node' };

async function viaWorker(config: PartialRunConfig): Promise<{ gaze: GazeOutput[]; events: EventRecord[]; hash: string }> {
  const w = new Worker(new URL('./simWorkerNode.ts', import.meta.url), { execArgv: ['--import', new URL('./ts-register.mjs', import.meta.url).href] });
  try {
    const client = createClient({ post: (m) => w.postMessage(m), onMessage: (cb: (m: FromWorker) => void) => w.on('message', cb) }, 'g1');
    await client.init(raw, { ...config, run: { ...config.run!, headless: true } }, ENV, { flow: false, held: false });
    const gaze: GazeOutput[] = [], events: EventRecord[] = [];
    let hash = '';
    let doneResolve = () => {};
    const done = new Promise<void>((r) => { doneResolve = r; });
    client.on((m) => {
      if (m.type === 'events') events.push(...m.records);
      if (m.type === 'gaze') gaze.push(m.output);
      if (m.type === 'done') { hash = m.runRecord.config.hash; doneResolve(); }
    });
    client.step(100_000);
    await done;
    await new Promise((r) => setTimeout(r, 200)); // a second `gaze` would arrive here
    return { gaze, events, hash };
  } finally { await w.terminate(); }
}

describe('gaze worker message', () => {
  it('gaze.worker_bytes_equal_direct_observer', { timeout: 300_000 }, async () => {
    const on = await viaWorker(cfg(true));
    expect(on.gaze.length).toBe(1);
    // Direct: the gate's method (p6-gaze.test.ts officeHour): step, feed new events, observe when a frame was recorded.
    const plan = loadPlan(raw) as Plan;
    const c = cfg(true), sim = createSim(plan, { ...c, run: { ...c.run!, headless: true } }, { build_hash: ENV.build_hash }); // same config (headless is in config.hash)
    const g = createGaze(plan, sim.config, { build_hash: ENV.build_hash });
    let seen = 0, frames = sim.log.count;
    while (!sim.done) {
      sim.step();
      for (; seen < sim.events.length; seen++) g.event(sim.events[seen]);
      if (sim.log.count === frames) continue;
      frames = sim.log.count;
      g.observe(sim.t, gazeSamples(sim));
    }
    const direct = encodeGaze(g.result()), worker = encodeGaze(on.gaze[0]);
    expect(worker.length).toBe(direct.length);
    expect(Buffer.compare(Buffer.from(worker), Buffer.from(direct))).toBe(0);
    // Gaze off: no message; the event log and config.hash are the same as with gaze on.
    const off = await viaWorker(cfg(false));
    expect(off.gaze.length).toBe(0);
    expect(JSON.stringify(off.events)).toBe(JSON.stringify(on.events));
    expect(off.hash).toBe(on.hash);
  });
});
