// Headless run through the sim worker (spec §2.6 `headless`, §3: no frames, no keyframes) for A/B run sets. Steps in
// chunks; an empty accumulator request after each chunk acts as an in-order acknowledgement and progress tick.
import type { PartialRunConfig, RunRecord } from '@behavior-sim/sim-core';
import { createClient } from '../worker/workerClient';

const CHUNK = 6000;

export async function runHeadless(plan: unknown, config: PartialRunConfig, runId: string, onProgress?: (t_s: number) => void, env?: { build_hash?: string; engine?: string }): Promise<RunRecord> {
  const w = new Worker(new URL('../worker/simWorker.entry.ts', import.meta.url), { type: 'module' });
  const client = createClient({ post: (m) => w.postMessage(m), onMessage: (cb) => w.addEventListener('message', (e) => cb(e.data)) }, runId);
  try {
    const cfg: PartialRunConfig = { ...config, run: { ...config.run, headless: true } };
    await client.init(plan, cfg, env);
    let record: RunRecord | null = null;
    const off = client.on((m) => { if (m.type === 'done') record = m.runRecord; });
    const started = new Date().toISOString();
    while (!record) {
      const ack = client.waitFor('accumulators');
      client.step(CHUNK);
      client.send({ type: 'snapshot', which: [] });
      const m = await ack;
      onProgress?.(m.t_s);
    }
    off();
    return { ...(record as RunRecord), started_at: started, finished_at: new Date().toISOString() };
  } finally {
    w.terminate();
  }
}
