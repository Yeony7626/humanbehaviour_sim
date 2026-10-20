// Design-metrics worker adapter (P6 rework): runs sim-core's pure design metrics off the page thread — the walk-time
// routes (A* + string pulling per anchor) can take seconds on a large plan. Transport injected (browser entry:
// designWorker.entry.ts; Node tests call `computeDesign` directly).
import { designRun, designSpatial, designStatic, loadPlan, resolveConfig, type DesignRun, type DesignStatic, type EventRecord, type HeldRecord, type PartialRunConfig, type RunRecord } from '@behavior-sim/sim-core';

export interface DesignRequest { type: 'design'; runId: string; plan: unknown; config: PartialRunConfig; runs: { record: RunRecord; events: EventRecord[]; held?: HeldRecord | null }[] }
export type DesignReply = { type: 'design'; runId: string; static: DesignStatic; runs: DesignRun[] } | { type: 'error'; runId: string; code: string; message: string };

export function computeDesign(rawPlan: unknown, config: PartialRunConfig, runs: DesignRequest['runs']): { static: DesignStatic; runs: DesignRun[] } {
  const plan = loadPlan(rawPlan);
  if (Array.isArray(plan)) throw new Error(`E_PLAN: ${plan.map((e) => `${e.code} ${e.message}`).join('; ')}`);
  const cfg = resolveConfig(config), sp = designSpatial(plan, cfg);
  return { static: designStatic(plan, cfg, sp), runs: runs.map((r) => designRun(plan, sp.grids, r.record, r.events, r.held)) };
}

export function attachDesign(io: { post(m: DesignReply): void; onMessage(cb: (m: DesignRequest) => void): void }) {
  io.onMessage((m) => {
    try { io.post({ type: 'design', runId: m.runId, ...computeDesign(m.plan, m.config, m.runs) }); }
    catch (e) { io.post({ type: 'error', runId: m.runId, code: 'E_DESIGN', message: e instanceof Error ? e.message : String(e) }); }
  });
}

/** Browser: one short-lived worker per request. */
export function designInWorker(rawPlan: unknown, config: PartialRunConfig, runs: DesignRequest['runs']): Promise<{ static: DesignStatic; runs: DesignRun[] }> {
  const w = new Worker(new URL('./designWorker.entry.ts', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    w.onmessage = (e: MessageEvent<DesignReply>) => {
      w.terminate();
      const m = e.data;
      if (m.type === 'design') resolve({ static: m.static, runs: m.runs }); else reject(new Error(`${m.code}: ${m.message}`));
    };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message)); };
    w.postMessage({ type: 'design', runId: 'design', plan: rawPlan, config, runs } satisfies DesignRequest);
  });
}
