// Analysis worker: tier-1 re-gaze (spec §3 "Analysis worker", §11.2; owner 2026-10-20, elements). `regaze` decodes a
// base run's gaze sample store and feeds it — the consumed records first (store order), then every tick — to sim-core's
// pure gaze pass on the variant plan. The sim worker is never involved; the base store is only read. Transport is
// injected (browser entry: gazeWorker.entry.ts; Node tests call `attachGazeAnalysis` with a fake IO).
import {
  configHash, createGaze, decodeSampleStore, gazeBuffers, hashOf, resolveConfig, variantHash, walkHash,
  type GazeOutput, type PartialRunConfig, type Plan, type Variant,
} from '@behavior-sim/sim-core';

export type ToGazeAnalysis = {
  type: 'regaze'; runId: string;
  /** A base run's `gaze_samples` store (not transferred: the UI keeps it for further variants). */
  base_store: ArrayBuffer;
  /** The applied variant plan (`applyVariant`'s result, loaded form). */
  variant_plan: Plan;
  /** The base run's partial config (the seed comes from the store header). */
  config: PartialRunConfig;
  /** The variant file, for its identity (`variant_hash`); without it the applied plan's hash stands in. */
  variant?: Pick<Variant, 'base' | 'edits'>;
};
export type FromGazeAnalysis =
  | { type: 'gaze'; runId: string; output: GazeOutput; variant: { base_run_id: string; base_plan_hash: string; variant_hash: string }; wall_ms?: number }
  | { type: 'error'; runId: string; code: string; message: string };

export interface GazeAnalysisIO {
  post(msg: FromGazeAnalysis, transfer?: Transferable[]): void;
  onMessage(cb: (msg: ToGazeAnalysis) => void): void;
  /** Wall clock in ms (the UI's; never inside sim-core). */
  now?(): number;
}

/**
 * Re-gaze a decoded store on a variant plan (§11.2). Refuses a variant whose walk projection differs from the store's
 * (tier 2: the walks would not be the base's) and a config whose hash differs from the store's.
 */
export function regaze(store: ArrayBuffer | Uint8Array, variantPlan: Plan, config: PartialRunConfig): { output: GazeOutput; base_run_id: string; base_plan_hash: string } {
  const d = decodeSampleStore(store instanceof Uint8Array ? store : new Uint8Array(store));
  if (walkHash(variantPlan) !== d.header.walk_hash) throw Object.assign(new Error('the variant changes the walks (tier 2): re-run it, re-gaze needs the same walks'), { code: 'E_REGAZE_TIER' });
  const cfg = resolveConfig({ ...config, run: { ...(config.run ?? {}), seed: d.header.seed }, gaze: { ...(config.gaze ?? {}), enabled: true } });
  if (configHash(cfg) !== d.header.config_hash) throw Object.assign(new Error('the config differs from the base run\'s'), { code: 'E_REGAZE_CONFIG' });
  const g = createGaze(variantPlan, cfg, { build_hash: d.header.build_hash });
  for (const e of d.events) g.event(e);
  for (const t of d.ticks) g.observe(t.t_s, t.samples);
  return { output: g.result(), base_run_id: d.header.run_id, base_plan_hash: d.header.plan_hash };
}

export function attachGazeAnalysis(io: GazeAnalysisIO): void {
  io.onMessage((msg) => {
    if (msg.type !== 'regaze') { io.post({ type: 'error', runId: (msg as { runId?: string }).runId ?? '', code: 'E_MESSAGE', message: `unknown message ${(msg as { type: string }).type}` }); return; }
    const t0 = io.now?.();
    try {
      const r = regaze(msg.base_store, msg.variant_plan, msg.config);
      const variant_hash = msg.variant ? variantHash(msg.variant) : hashOf(msg.variant_plan);
      io.post({ type: 'gaze', runId: msg.runId, output: r.output, variant: { base_run_id: r.base_run_id, base_plan_hash: r.base_plan_hash, variant_hash }, wall_ms: t0 === undefined ? undefined : io.now!() - t0 }, gazeBuffers(r.output));
    } catch (e) {
      io.post({ type: 'error', runId: msg.runId, code: (e as { code?: string }).code ?? 'E_INTERNAL', message: e instanceof Error ? e.message : String(e) });
    }
  });
}
