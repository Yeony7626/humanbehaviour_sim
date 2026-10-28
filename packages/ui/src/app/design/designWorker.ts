// Design-metrics worker adapter (P6 rework): runs sim-core's pure design metrics off the page thread — the walk-time
// routes (A* + string pulling per anchor) can take seconds on a large plan. Transport injected (browser entry:
// designWorker.entry.ts; Node tests call `computeDesign` directly).
// Owner decision 2026-10-20 (instant geometry, quick look): a request with no runs is the geometry tier (plan routes
// only, before any simulation); `withStatic: false` skips the plan routes when the geometry tier already has them, so the
// quick look and the full set only pay for the per-seed metrics.
import { designRun, designSpatial, designStatic, loadPlan, programmesOf, residentialStatic, resolveConfig, type DesignRun, type DesignStatic, type EventRecord, type HeldRecord, type PartialRunConfig, type RunRecord } from '@behavior-sim/sim-core';

export interface DesignRequest { type: 'design'; runId: string; plan: unknown; config: PartialRunConfig; runs: { record: RunRecord; events: EventRecord[]; held?: HeldRecord | null }[]; withStatic?: boolean }
export type DesignReply = { type: 'design'; runId: string; static: DesignStatic | null; runs: DesignRun[] } | { type: 'error'; runId: string; code: string; message: string };

export function computeDesign(rawPlan: unknown, config: PartialRunConfig, runs: DesignRequest['runs']): { static: DesignStatic; runs: DesignRun[] };
export function computeDesign(rawPlan: unknown, config: PartialRunConfig, runs: DesignRequest['runs'], withStatic: boolean): { static: DesignStatic | null; runs: DesignRun[] };
export function computeDesign(rawPlan: unknown, config: PartialRunConfig, runs: DesignRequest['runs'], withStatic = true): { static: DesignStatic | null; runs: DesignRun[] } {
  const plan = loadPlan(rawPlan);
  if (Array.isArray(plan)) throw new Error(`E_PLAN: ${plan.map((e) => `${e.code} ${e.message}`).join('; ')}`);
  const cfg = resolveConfig(config), sp = designSpatial(plan, cfg);
  const st = withStatic ? designStatic(plan, cfg, sp) : null;
  // Step 3: residential run metrics need the residential static part (first-choice spaces); computed once here.
  const res = st ? st.residential : programmesOf(plan, cfg).includes('residential') ? residentialStatic(plan, cfg, sp) : undefined;
  return { static: st, runs: runs.map((r) => designRun(plan, sp.grids, r.record, r.events, r.held, cfg, res)) };
}

export function attachDesign(io: { post(m: DesignReply): void; onMessage(cb: (m: DesignRequest) => void): void }) {
  io.onMessage((m) => {
    try { io.post({ type: 'design', runId: m.runId, ...computeDesign(m.plan, m.config, m.runs, m.withStatic !== false) }); }
    catch (e) { io.post({ type: 'error', runId: m.runId, code: 'E_DESIGN', message: e instanceof Error ? e.message : String(e) }); }
  });
}

/** Browser: one short-lived worker per request; an abort terminates it. */
export function designInWorker(rawPlan: unknown, config: PartialRunConfig, runs: DesignRequest['runs']): Promise<{ static: DesignStatic; runs: DesignRun[] }>;
export function designInWorker(rawPlan: unknown, config: PartialRunConfig, runs: DesignRequest['runs'], opts: { withStatic?: boolean; signal?: AbortSignal }): Promise<{ static: DesignStatic | null; runs: DesignRun[] }>;
export function designInWorker(rawPlan: unknown, config: PartialRunConfig, runs: DesignRequest['runs'], opts: { withStatic?: boolean; signal?: AbortSignal } = {}): Promise<{ static: DesignStatic | null; runs: DesignRun[] }> {
  if (opts.signal?.aborted) return Promise.reject(new Error('cancelled'));
  const w = new Worker(new URL('./designWorker.entry.ts', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    const abort = () => { w.terminate(); reject(new Error('cancelled')); };
    opts.signal?.addEventListener('abort', abort, { once: true });
    const done = () => { opts.signal?.removeEventListener('abort', abort); w.terminate(); };
    w.onmessage = (e: MessageEvent<DesignReply>) => {
      done();
      const m = e.data;
      if (m.type === 'design') resolve({ static: m.static, runs: m.runs }); else reject(new Error(`${m.code}: ${m.message}`));
    };
    w.onerror = (e) => { done(); reject(new Error(e.message)); };
    w.postMessage({ type: 'design', runId: 'design', plan: rawPlan, config, runs, withStatic: opts.withStatic !== false } satisfies DesignRequest);
  });
}
