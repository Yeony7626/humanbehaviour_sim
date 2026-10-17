import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import { createSim, loadPlan, type FromWorker, type PartialRunConfig, type Plan } from '@behavior-sim/sim-core';
import { createClient } from '../src/worker/workerClient';

const raw = JSON.parse(readFileSync(new URL('../../../fixtures/plans/office-floor.json', import.meta.url), 'utf8'));
const config: PartialRunConfig = {
  run: { seed: 42, duration_s: 150, walk_cell_m: 0.25, batch_frames: 20, keyframe_every_s: 60, snapshot_every_s: 60, snapshot_offset_s: 30 },
  population: {
    actors: [
      { arrive_s: 0, agenda: [{ target: 'L01-work-t0', dwell_s: 40 }, { level: 'L01', point: [27.5, 3], dwell_s: 10 }] },
      { arrive_s: 5, role: 'visitor', agenda: [{ target: 'L00-counter', dwell_s: 30 }, { target: 'L01-office-t0', dwell_s: 60 }] },
    ],
  },
};

/** Node 24 strips types natively; the hook resolves extensionless imports. The worker runs the same adapter over parentPort. */
function spawn() {
  const w = new Worker(new URL('./simWorkerNode.ts', import.meta.url), { execArgv: ['--import', new URL('./ts-register.mjs', import.meta.url).href] });
  return { w, port: { post: (m: unknown) => w.postMessage(m), onMessage: (cb: (m: FromWorker) => void) => w.on('message', cb) } };
}

describe('P2 worker', () => {
  it('worker.node_log_equals_worker_frames', { timeout: 60_000 }, async () => {
    // Direct Node run.
    const plan = loadPlan(raw) as Plan;
    const direct = createSim(plan, config, { run_id: 'r1' });
    while (!direct.done) direct.step();

    // Same run through the worker protocol over worker_threads.
    const { w, port } = spawn();
    const errors: string[] = [];
    w.on('error', (e) => errors.push(String(e)));
    const client = createClient(port, 'r1');
    const frames: Float32Array[] = [], events: unknown[] = [];
    let keyframes = 0, snapshots = 0;
    client.on((m) => {
      if (m.type === 'frames') { frames.push(m.buffer); expect(m.buffer.length).toBe(m.count * direct.frame_stride); }
      if (m.type === 'events') events.push(...m.records);
      if (m.type === 'keyframe') keyframes++;
      if (m.type === 'snapshot') snapshots++;
    });
    const ready = await client.init(raw, config);
    expect(ready.max_actors).toBe(direct.max_actors);
    expect(ready.frame_stride).toBe(direct.frame_stride);
    expect(ready.levels.map((l) => l.id)).toEqual(plan.levels.map((l) => l.id));
    client.speed(1e6); // run flat out
    const done = client.waitFor('done');
    client.start();
    const { runRecord } = await done;
    await w.terminate();
    expect(errors).toEqual([]);

    const total = frames.reduce((s, f) => s + f.length, 0);
    const all = new Float32Array(total);
    frames.reduce((o, f) => { all.set(f, o); return o + f.length; }, 0);
    expect(all.length).toBe(direct.log.frames.length);
    expect(Buffer.compare(Buffer.from(all.buffer), Buffer.from(direct.log.bytes()))).toBe(0);
    expect(Buffer.compare(Buffer.from(JSON.stringify(events)), Buffer.from(JSON.stringify(direct.events)))).toBe(0);
    expect(keyframes).toBe(3); // t = 0, 60, 120
    expect(snapshots).toBe(direct.snapshots.length);
    expect(runRecord.plan.hash).toBe(direct.runRecord().plan.hash);
    expect(runRecord.config.hash).toBe(direct.runRecord().config.hash);
    expect(runRecord.steps).toBe(direct.steps);
  });

  it('worker.seek_resumes_byte_identical', { timeout: 60_000 }, async () => {
    const plan = loadPlan(raw) as Plan;
    const direct = createSim(plan, config, { run_id: 'r2' });
    while (!direct.done) direct.step();
    const { w, port } = spawn();
    const client = createClient(port, 'r2');
    const after: Float32Array[] = [];
    let seeking = true;
    client.on((m) => { if (m.type === 'frames' && !seeking) after.push(m.buffer); });
    await client.init(raw, config);
    client.step(1000); // 0 … 100 s: keyframes 0 and 60 s recorded
    await new Promise((r) => setTimeout(r, 200));
    const seeked = await client.seek(70); // outside the "ring": restore keyframe 60 s, step silently to 70 s
    expect(seeked.t_s).toBeCloseTo(70 - direct.dt, 9);
    seeking = false;
    client.speed(1e6);
    const done = client.waitFor('done');
    client.start();
    await done;
    await w.terminate();
    const total = after.reduce((s, f) => s + f.length, 0), got = new Float32Array(total);
    after.reduce((o, f) => { got.set(f, o); return o + f.length; }, 0);
    const from = 700 / direct.config.run.record_every_steps; // first frame index posted after the seek
    const want = direct.log.frames.subarray(from * direct.frame_stride);
    expect(got.length).toBe(want.length);
    expect(Buffer.compare(Buffer.from(got.buffer), Buffer.from(want.slice().buffer))).toBe(0);
  });
});
