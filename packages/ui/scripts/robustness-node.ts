// Robustness check in Node (owner decision 2026-10-20), for a reproducible report outside the browser: the same base A/B
// (5 paired seeds), the same 9 assumption variants × 3 paired seeds (ab/robustness.ts), the same sim worker adapter
// (test/simWorkerNode.ts over worker_threads), the same design metrics, scorecard rows and holds / depends rule as the
// app's "Check robustness" button. Only the transport and the lane count differ.
//   node --import ./test/ts-register.mjs scripts/robustness-node.ts <planA> <planB> [lanes] [out.json]
// Plans by fixture name (fixtures/plans/<name>.json); config = the app's ARCH540 / office scenes (office preset, 0.25 m
// walk grid, 15-min snapshots, one person per desk) with assigned desks.
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { loadPlan, resolveConfig, type Plan, type EventRecord, type FromWorker, type HeldRecord, type PartialRunConfig, type RunRecord } from '@behavior-sim/sim-core';
import { createClient } from '../src/worker/workerClient';
import { computeDesign } from '../src/app/design/designWorker';
import { buildModel, presentPeak, type DesignModel } from '../src/app/design/model';
import { scorecardRows, rowVerdict } from '../src/ab/scorecard';
import { badgeText, CLASS_WORDS, robustness, robustSentence, ROBUSTNESS, variantConfig, variantLabel } from '../src/ab/robustness';
import { rowConfidence } from '../src/app/design/confidence';

const [nameA = 'arch540-a-private-offices', nameB = 'arch540-b-open-benching', lanesArg, outArg] = process.argv.slice(2);
const LANES = Number(lanesArg) || Math.max(1, Math.min(6, availableParallelism() - 2));
const plan = (n: string) => JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${n}.json`, import.meta.url), 'utf8'));
const RAW = [plan(nameA), plan(nameB)];
const BASE: PartialRunConfig = { preset: 'office', run: { seed: 1, walk_cell_m: 0.25, snapshot_every_s: 900, snapshot_offset_s: 450 }, occupancy: { k_meas: { default: 1, peak: 1 }, desk_policy: 'assigned' } };
const BASE_SEEDS = [1, 2, 3, 4, 5];
const t0 = Date.now(), secs = () => ((Date.now() - t0) / 1000).toFixed(0);

interface Day { record: RunRecord; events: EventRecord[]; held: HeldRecord | null; peak: number }
/** One headless day through the app's sim worker adapter (flow recorder off: a read-only observer). */
async function runDay(raw: unknown, cfg: PartialRunConfig, seed: number, id: string): Promise<Day> {
  const w = new Worker(new URL('../test/simWorkerNode.ts', import.meta.url), { execArgv: ['--import', new URL('../test/ts-register.mjs', import.meta.url).href] });
  try {
    const client = createClient({ post: (m) => w.postMessage(m), onMessage: (cb) => w.on('message', cb) }, id);
    await client.init(raw, { ...cfg, run: { ...cfg.run!, seed, headless: true } }, { build_hash: 'node', engine: 'node' }, { flow: false });
    const events: EventRecord[] = [], snaps: { per_space: Record<string, number> }[] = [];
    let record: RunRecord | null = null, held: HeldRecord | null = null;
    client.on((m: FromWorker) => {
      if (m.type === 'events') events.push(...m.records);
      if (m.type === 'snapshot') snaps.push(m);
      if (m.type === 'done') { record = m.runRecord; held = m.held ?? null; }
    });
    while (!record) { const ack = client.waitFor('accumulators'); client.step(6000); client.send({ type: 'snapshot', which: [] }); await ack; }
    return { record: record as RunRecord, events, held, peak: presentPeak(snaps) };
  } finally { await w.terminate(); }
}

/** FIFO limiter (the app's ab/robustnessRun.ts `limiter`, inlined: that module pulls in browser-only run-set code). */
function limiter(n: number) {
  let active = 0; const q: (() => void)[] = [];
  const next = () => { if (active < n && q.length) { active++; q.shift()!(); } };
  return <T,>(task: () => Promise<T>) => new Promise<T>((res, rej) => { q.push(() => { task().then(res, rej).finally(() => { active--; next(); }); }); next(); });
}
const gate = limiter(LANES);

async function runSet(side: 0 | 1, cfg: PartialRunConfig, seeds: number[], tag: string): Promise<DesignModel> {
  const days = await Promise.all(seeds.map((s) => gate(() => runDay(RAW[side], cfg, s, `${tag}-${side ? 'B' : 'A'}-${s}`))));
  const d = computeDesign(RAW[side], cfg, days.map((x) => ({ record: x.record, events: x.events, held: x.held })));
  const p = loadPlan(RAW[side]) as Plan;
  return buildModel(p, resolveConfig({ ...cfg, run: { ...cfg.run!, seed: seeds[0] } }), d.static, d.runs, days.map((x) => x.record), days.map((x) => x.peak));
}

const wall: Record<string, number> = {};
const timed = async <T,>(k: string, f: () => Promise<T>) => { const s = Date.now(); const r = await f(); wall[k] = (Date.now() - s) / 1000; console.log(`${secs()} s · ${k} done (${wall[k].toFixed(0)} s)`); return r; };

console.log(`lanes ${LANES}; base ${BASE_SEEDS.length} seeds, ${ROBUSTNESS.variants.length} variants × ${ROBUSTNESS.seeds.length} seeds`);
const baseP = timed('base', () => Promise.all([runSet(0, BASE, BASE_SEEDS, 'base'), runSet(1, BASE, BASE_SEEDS, 'base')]));
const varP = ROBUSTNESS.variants.map((v) => timed(v.id, () => Promise.all([runSet(0, variantConfig(BASE, v), ROBUSTNESS.seeds, v.id), runSet(1, variantConfig(BASE, v), ROBUSTNESS.seeds, v.id)])));
const [A, B] = await baseP;
const vs = await Promise.all(varP);
const total_s = (Date.now() - t0) / 1000;

const base = scorecardRows(A, B);
const sub = (m: DesignModel) => buildModel(m.plan, m.config, m.static, m.runs.slice(0, 3), m.records.slice(0, 3), m.people.present_peak.slice(0, 3));
const control = scorecardRows(sub(A), sub(B));
const res = robustness(base, control, ROBUSTNESS.variants.map((v, i) => ({ v, label: variantLabel(v, BASE), rows: scorecardRows(vs[i][0], vs[i][1]) })));
const rows = base.map((x) => { const r = res.get(x.key)!; const c = rowConfidence(x, A, B); return { key: x.key, q: x.def.q, label: x.label, verdict: rowVerdict(x), base: r.base ? CLASS_WORDS[r.base] : null, status: r.status, badge: badgeText(r), detail: robustSentence(r), confidence: c?.label, assumptions: c?.assumptions ?? [] }; });
const out = { planA: nameA, planB: nameB, lanes: LANES, total_s, wall, rows };
writeFileSync(outArg ?? 'robustness-node.json', JSON.stringify(out, null, 2));
for (const r of rows.filter((x) => x.base || x.status !== 'not tested' || /too close/.test(x.detail))) console.log(`Q${r.q} | ${r.label} | ${r.base ?? '—'} | ${r.badge} | ${r.detail}`);
console.log(`total ${total_s.toFixed(0)} s`);
process.exit(0);
