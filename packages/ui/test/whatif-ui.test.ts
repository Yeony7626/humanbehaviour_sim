// What-if UI (spec §3 `gaze_samples` and analysis-worker `regaze`, §11.2; owner 2026-10-20, elements). Coding-agent
// test, not a gate file: the sim worker posts its sample store after `gaze`; the analysis worker's re-gaze of a tier-1
// variant on that store equals gaze alongside a fresh run of the variant; a tier-2 variant is refused; the controller
// re-gazes a tier-1 edit through injected ports and leaves the base store untouched; the model helpers round-trip.
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import {
  applyVariant, createGaze, createSim, encodeGaze, gazeSamples, hashOf, loadPlan,
  type FromWorker, type GazeOutput, type PartialRunConfig, type Plan, type Variant,
} from '@behavior-sim/sim-core';
import { createClient } from '../src/worker/workerClient';
import { attachGazeAnalysis, regaze, type FromGazeAnalysis, type ToGazeAnalysis } from '../src/analysis/gazeWorker';
import { WhatIfCtl, type GazePortFactory } from '../src/whatif/run';
import { appliedPlanJson, evaluate, emptyVariant, parseVariantFile, placePolygon, placeSegment, variantFileText, withEdit } from '../src/whatif/model';
import { presetOf } from '../src/whatif/presets';
import { GazeRun, gazeRunConfig } from '../src/gaze/store';

const raw = JSON.parse(readFileSync(new URL('../../../fixtures/whatif/office-floor-furnished.json', import.meta.url), 'utf8'));
const base = loadPlan(raw) as Plan;
const cfg: PartialRunConfig = {
  preset: 'office', run: { seed: 1, walk_cell_m: 0.25, record_every_steps: 5 },
  scenario: { window: { start_s: 9 * 3600, end_s: 9 * 3600 + 600 } }, occupancy: { k_meas: { default: 1, peak: 1 }, k_user: raw.meta.p3.k_user }, gaze: { enabled: true },
};
const ENV = { build_hash: 'whatif-test', engine: 'node' };
const variant = (edits: Variant['edits']): Variant => ({ variant_version: '1.0', id: 'v', base: { plan_id: base.id, plan_hash: hashOf(base) }, edits });
const tier1 = variant([{ op: 'modify', id: 'L01-halfwall', set: { height_m: 1.5 } }]);

async function workerRun(rawPlan: unknown): Promise<{ gaze: GazeOutput; store: ArrayBuffer; order: string[] }> {
  const w = new Worker(new URL('./simWorkerNode.ts', import.meta.url), { execArgv: ['--import', new URL('./ts-register.mjs', import.meta.url).href] });
  try {
    const client = createClient({ post: (m) => w.postMessage(m), onMessage: (cb: (m: FromWorker) => void) => w.on('message', cb) }, 'w1');
    await client.init(rawPlan, gazeRunConfig(cfg, 1), ENV, { flow: false, held: false });
    let gaze: GazeOutput | null = null, store: ArrayBuffer | null = null;
    const order: string[] = [];
    const got = new Promise<void>((resolve) => client.on((m) => {
      if (m.type === 'done' || m.type === 'gaze' || m.type === 'gaze_samples') order.push(m.type);
      if (m.type === 'gaze') gaze = m.output;
      if (m.type === 'gaze_samples') { store = m.store; resolve(); }
    }));
    client.step(100_000);
    await got;
    return { gaze: gaze!, store: store!, order };
  } finally { await w.terminate(); }
}

describe('what-if UI (coding agent)', () => {
  it('worker store → analysis re-gaze ≡ gaze alongside a fresh run of the variant; tier 2 refused', { timeout: 600_000 }, async () => {
    const b = await workerRun(raw);
    expect(b.order).toEqual(['done', 'gaze', 'gaze_samples']);
    expect(b.store.byteLength).toBeGreaterThan(0);
    const v = applyVariant(base, tier1) as Plan;
    // Fresh: gaze alongside a fresh run of the variant (direct method of the gates).
    const sim = createSim(v, gazeRunConfig(cfg, 1), { build_hash: ENV.build_hash }), g = createGaze(v, sim.config, { build_hash: ENV.build_hash });
    let seen = 0, frames = sim.log.count;
    while (!sim.done) { sim.step(); for (; seen < sim.events.length; seen++) g.event(sim.events[seen]); if (sim.log.count === frames) continue; frames = sim.log.count; g.observe(sim.t, gazeSamples(sim)); }
    const fresh = encodeGaze(g.result());
    const copy = b.store.slice(0);
    const re = regaze(b.store, v, gazeRunConfig(cfg, 1));
    expect(Buffer.compare(Buffer.from(encodeGaze(re.output)), Buffer.from(fresh))).toBe(0);
    expect(Buffer.compare(Buffer.from(b.store), Buffer.from(copy))).toBe(0);
    // Through the worker IO, with the variant identity.
    const posted: FromGazeAnalysis[] = [];
    let handler: (m: ToGazeAnalysis) => void = () => {};
    attachGazeAnalysis({ post: (m) => posted.push(m), onMessage: (cb) => { handler = cb; } });
    handler({ type: 'regaze', runId: 'r', base_store: b.store, variant_plan: v, config: gazeRunConfig(cfg, 1), variant: tier1 });
    const m = posted[0];
    expect(m.type).toBe('gaze');
    if (m.type === 'gaze') { expect(m.variant.base_plan_hash).toBe(hashOf(base)); expect(Buffer.compare(Buffer.from(encodeGaze(m.output)), Buffer.from(fresh))).toBe(0); }
    // Tier 2: walks would differ.
    const moved = applyVariant(base, variant([{ op: 'move', id: 'L00-planter', translate: [3, 0] }])) as Plan;
    handler({ type: 'regaze', runId: 'r2', base_store: b.store, variant_plan: moved, config: cfg });
    expect(posted[1]).toMatchObject({ type: 'error', code: 'E_REGAZE_TIER' });

    // Controller: a tier-1 edit re-gazes each base seed with a store through the injected port.
    const run = new GazeRun(raw, cfg, ENV);
    run.outputs.set(1, b.gaze); run.stores.set(1, b.store);
    const port: GazePortFactory = () => {
      let cb: (m: FromGazeAnalysis) => void = () => {};
      const io = { post: (m: FromGazeAnalysis) => queueMicrotask(() => cb(m)), onMessage: (c: (m: ToGazeAnalysis) => void) => { inbox = c; } };
      let inbox: (m: ToGazeAnalysis) => void = () => {};
      attachGazeAnalysis(io);
      return { post: (m) => inbox(m), onMessage: (c) => { cb = c; }, terminate: () => {} };
    };
    const ctl = new WhatIfCtl(base, raw, cfg, ENV, run, port, undefined, () => 0, 0);
    ctl.edit(tier1.edits[0]);
    expect(ctl.ev.cls).toMatchObject({ tier: 1, sim_tier: 1 });
    await new Promise<void>((resolve) => { const off = ctl.onChange(() => { if (ctl.result()?.phase === 'done') { off(); resolve(); } }); });
    expect(ctl.result()!.seeds.get(1)!.method).toBe('re-gaze');
    expect(Buffer.compare(Buffer.from(encodeGaze(ctl.result()!.seeds.get(1)!.out)), Buffer.from(fresh))).toBe(0);
    expect(ctl.variantOut()).not.toBeNull();
    ctl.dispose();
  });

  it('model: presets place elements; edits merge; the variant file and the applied plan.json round-trip', () => {
    const half = presetOf('half-wall')!, couch = presetOf('couch')!;
    let v = emptyVariant(base);
    v = withEdit(v, { op: 'add', element: placeSegment(half, 'v-half-wall-1', 'L01', [14, 7], [16, 7]) });
    v = withEdit(v, { op: 'move', id: 'v-half-wall-1', translate: [0.1, 0] });
    v = withEdit(v, { op: 'move', id: 'v-half-wall-1', translate: [0.2, 0] });
    expect(v.edits.length).toBe(2);
    expect(v.edits[1]).toMatchObject({ op: 'move', translate: [0.30000000000000004, 0] });
    const ev = evaluate(base, v);
    expect(ev.cls).toMatchObject({ sim_tier: 2 }); // a blocking half wall changes the walks
    v = withEdit(emptyVariant(base), { op: 'add', element: placePolygon(couch, 'v-couch-1', 'L00', [22.5, 7.5]) });
    expect(evaluate(base, v).cls).toMatchObject({ tier: 3, sim_tier: 2 });
    const back = parseVariantFile(variantFileText(v), base);
    expect(back).toEqual(v);
    expect(parseVariantFile('{}', base)).toHaveProperty('error');
    const ap = evaluate(base, v).applied!;
    expect(hashOf(loadPlan(appliedPlanJson(raw, ap)) as Plan)).toBe(hashOf(ap));
  });
});
