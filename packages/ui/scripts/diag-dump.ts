// Diagnosis data dump (coding-agent helper, not a gate): base A/B over N seeds with the app's ARCH540 scene config; writes
// the design inputs (static, per-seed design runs, records, peaks) and the per-seed room counts at each snapshot, so the
// diagnosis derivation can be re-run on real numbers without simulating again.
//   node --import ./test/ts-register.mjs scripts/diag-dump.ts <nSeeds> <out.json> [planA] [planB]
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import type { EventRecord, FromWorker, HeldRecord, PartialRunConfig, RunRecord } from '@behavior-sim/sim-core';
import { createClient } from '../src/worker/workerClient';
import { computeDesign } from '../src/app/design/designWorker';
import { presentPeak } from '../src/app/design/model';

const [nSeedsArg, outArg, pa, pb] = process.argv.slice(2);
const SEEDS = Array.from({ length: Number(nSeedsArg) || 5 }, (_, i) => i + 1);
const names = [pa ?? 'arch540-a-private-offices', pb ?? 'arch540-b-open-benching'];
const RAW = names.map((n) => JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${n}.json`, import.meta.url), 'utf8')));
export const BASE: PartialRunConfig = { preset: 'office', run: { seed: 1, walk_cell_m: 0.25, snapshot_every_s: 900, snapshot_offset_s: 450 }, occupancy: { k_meas: { default: 1, peak: 1 }, desk_policy: 'assigned' } };
const t0 = Date.now();

async function runDay(raw: unknown, seed: number, id: string) {
  const w = new Worker(new URL('../test/simWorkerNode.ts', import.meta.url), { execArgv: ['--import', new URL('../test/ts-register.mjs', import.meta.url).href] });
  try {
    const client = createClient({ post: (m) => w.postMessage(m), onMessage: (cb) => w.on('message', cb) }, id);
    await client.init(raw, { ...BASE, run: { ...BASE.run!, seed, headless: true } }, { build_hash: 'node', engine: 'node' }, { flow: false });
    const events: EventRecord[] = [], snaps: { t_s: number; per_space: Record<string, number> }[] = [];
    let record: RunRecord | null = null, held: HeldRecord | null = null;
    client.on((m: FromWorker) => {
      if (m.type === 'events') events.push(...m.records);
      if (m.type === 'snapshot') snaps.push({ t_s: (m as { t_s: number }).t_s, per_space: m.per_space });
      if (m.type === 'done') { record = m.runRecord; held = m.held ?? null; }
    });
    while (!record) { const ack = client.waitFor('accumulators'); client.step(6000); client.send({ type: 'snapshot', which: [] }); await ack; }
    console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s · ${id}`);
    return { record: record as RunRecord, events, held, peak: presentPeak(snaps), snaps };
  } finally { await w.terminate(); }
}
function limiter(n: number) {
  let active = 0; const q: (() => void)[] = [];
  const next = () => { if (active < n && q.length) { active++; q.shift()!(); } };
  return <T,>(task: () => Promise<T>) => new Promise<T>((res, rej) => { q.push(() => { task().then(res, rej).finally(() => { active--; next(); }); }); next(); });
}
const gate = limiter(6);
async function side(i: number) {
  const days = await Promise.all(SEEDS.map((s) => gate(() => runDay(RAW[i], s, `${names[i]}-${s}`))));
  const d = computeDesign(RAW[i], BASE, days.map((x) => ({ record: x.record, events: x.events, held: x.held })));
  return { name: names[i], static: d.static, runs: d.runs, records: days.map((x) => x.record), peaks: days.map((x) => x.peak), snaps: days.map((x) => x.snaps) };
}
const out = await Promise.all([side(0), side(1)]);
writeFileSync(outArg ?? 'diag-dump.json', JSON.stringify({ seeds: SEEDS, config: BASE, sides: out }));
console.log('done', ((Date.now() - t0) / 1000).toFixed(0));
process.exit(0);
