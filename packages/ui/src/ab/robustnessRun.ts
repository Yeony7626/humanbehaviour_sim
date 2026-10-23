// Browser runner of the A/B robustness check (owner decision 2026-10-20): re-runs plan A and plan B under each assumption
// variant of ab/robustness.ts (3 paired seeds each, lean run sets: no flows, no quick look), a few variants at a time in
// the background, each variant side cached like any run set (the config hash differs per variant, so each is its own
// entry), with progress, a time estimate and cancel. The rows of each variant feed `robustness()`.
import { LIBRARY_HASH, loadPlan, resolveConfig, type PartialRunConfig, type Plan } from '@behavior-sim/sim-core';
import { aggregate } from '../runset/aggregate';
import { cacheKey, loadCached, saveCached } from '../runset/cache';
import { SeedSet } from '../app/design/seedSet';
import { buildModel, type DesignModel } from '../app/design/model';
import { scorecardRows, type Row } from './scorecard';
import { robustness, ROBUSTNESS, variantConfig, variantLabel, variantsFor, type RowRobustness, type Variant } from './robustness';

export interface VariantState { v: Variant; label: string; phase: 'queued' | 'running' | 'done' | 'cached' | 'error'; progress: number; rows: Row[] | null; error?: string; models?: [DesignModel, DesignModel]; wall_s?: number }
export interface CheckState { phase: 'idle' | 'running' | 'done' | 'cancelled' | 'error'; startedAt: number; elapsed_s: number; progress: number; eta_s: number | null; estimate_s: number | null; message: string }

/** Simulations at once over all variants (A), within the cores less two.
 *  Memory sets the ceiling, not the cores: each simulation is a worker thread inside the page, and with the A/B results
 *  held in memory, 18 and then 10 simultaneous ARCH540 days stalled the page on the 16 GB development machine; 6 is one
 *  run set's own lane count (seedLanes). */
export const MAX_SIMS = 6;
export const simLanes = () => Math.max(1, Math.min(MAX_SIMS, (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4) - 2));

/** FIFO limiter: at most `n` tasks in flight; waiting tasks start in the order they asked (the first variants first). */
export function limiter(n: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const queue: (() => void)[] = [];
  const next = () => { if (active < n && queue.length) { active++; queue.shift()!(); } };
  return <T,>(task: () => Promise<T>) => new Promise<T>((resolve, reject) => {
    queue.push(() => { task().then(resolve, reject).finally(() => { active--; next(); }); });
    next();
  });
}

/** The base rows at the variant seeds (the control): the base models rebuilt from their first 3 seeds. */
export function controlModel(m: DesignModel, n = ROBUSTNESS.seeds.length): DesignModel | null {
  if (m.runs.length < n) return null;
  if (m.runs.length === n) return m;
  return buildModel(m.plan, m.config, m.static, m.runs.slice(0, n), m.records.slice(0, n), m.people.present_peak.slice(0, n));
}

/** The variants of a stated plan pair (§11.5 selection by `applies_to`); all nine when a side does not load. */
export function pairVariants(planA: unknown, planB: unknown, base: PartialRunConfig): Variant[] {
  try {
    const a = loadPlan(planA), b = loadPlan(planB);
    if (Array.isArray(a) || Array.isArray(b)) return [...ROBUSTNESS.variants];
    return variantsFor(a as Plan, b as Plan, resolveConfig(base));
  } catch { return [...ROBUSTNESS.variants]; }
}

export class RobustnessCheck {
  variants: VariantState[];
  state: CheckState = { phase: 'idle', startedAt: 0, elapsed_s: 0, progress: 0, eta_s: null, estimate_s: null, message: '' };
  readonly controlRows: Row[] | null;
  private sets = new Set<SeedSet>();
  private cancelled = false;
  private gate: <T>(task: () => Promise<T>) => Promise<T>;
  private listeners = new Set<() => void>();
  /** Listeners of finished variants only: the scorecard badges re-render then, not on every progress tick (a 1 s
   *  re-render of the whole A/B view — flow panes, delta maps — starved the page on ARCH540). */
  private resultListeners = new Set<() => void>();
  /** Bumped when a variant finishes (or the check ends): the scorecard's memo key. */
  version = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  /** `baseWall_s`: wall time of the base A/B full sets (the larger side), for the first time estimate. */
  constructor(readonly planA: unknown, readonly planB: unknown, readonly base: PartialRunConfig, readonly baseA: DesignModel, readonly baseB: DesignModel, private env: { build_hash: string; engine: string }, baseWall_s?: number, readonly lanes = simLanes()) {
    this.variants = pairVariants(planA, planB, base).map((v) => ({ v, label: variantLabel(v, base), phase: 'queued', progress: 0, rows: null }));
    const ca = controlModel(baseA), cb = controlModel(baseB);
    this.controlRows = ca && cb ? scorecardRows(ca, cb) : null;
    // First estimate (before any progress): the base A/B ran its 2 × N simulated days side by side in about `baseWall_s`,
    // so each lane takes about that per day; the check has variants × 2 × 3 days on `lanes` lanes (an upper bound: A's
    // days are shorter than B's).
    if (baseWall_s && baseWall_s > 0) this.state.estimate_s = (baseWall_s * this.variants.length * 2 * ROBUSTNESS.seeds.length) / this.lanes;
    this.gate = limiter(this.lanes);
  }

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  onResult(cb: () => void) { this.resultListeners.add(cb); return () => { this.resultListeners.delete(cb); }; }
  private emitResult() { this.version++; for (const l of this.resultListeners) l(); }
  private emit() { for (const l of this.listeners) l(); }
  private tick() {
    const s = this.state;
    s.elapsed_s = s.startedAt ? (Date.now() - s.startedAt) / 1000 : 0;
    const live = this.variants.filter((x) => x.phase !== 'cached');
    s.progress = this.variants.reduce((t, x) => t + (x.phase === 'done' || x.phase === 'cached' || x.phase === 'error' ? 1 : x.progress), 0) / this.variants.length;
    const lp = live.length ? live.reduce((t, x) => t + (x.phase === 'done' || x.phase === 'error' ? 1 : x.progress), 0) / live.length : 1;
    s.eta_s = lp > 0.03 && lp < 1 ? (s.elapsed_s * (1 - lp)) / lp : lp >= 1 ? 0 : null;
    this.emit();
  }

  /** The per-row result so far. */
  result(baseRows: readonly Row[]): Map<string, RowRobustness> {
    return robustness(baseRows, this.controlRows, this.variants.map((x) => ({ v: x.v, label: x.label, rows: x.rows })));
  }

  cancel() {
    this.cancelled = true;
    for (const s of this.sets) s.cancel();
    if (this.timer) clearInterval(this.timer);
    if (this.state.phase === 'running') { this.state = { ...this.state, phase: 'cancelled', message: 'cancelled' }; this.emit(); }
  }

  async run(): Promise<this> {
    this.state = { ...this.state, phase: 'running', startedAt: Date.now(), message: `${this.variants.length} variants × ${ROBUSTNESS.seeds.length} paired seeds, up to ${this.lanes} simulations at a time` };
    this.timer = setInterval(() => this.tick(), 1000);
    // Every variant starts now; the shared limiter admits the simulations in variant order.
    await Promise.all(this.variants.map((x) => this.one(x)));
    if (this.timer) clearInterval(this.timer);
    if (!this.cancelled) {
      const errs = this.variants.filter((x) => x.phase === 'error').length;
      this.state = { ...this.state, phase: 'done', message: `${this.variants.length - errs} of ${this.variants.length} variants${errs ? `, ${errs} failed` : ''}` };
      this.tick();
      this.emitResult();
    }
    return this;
  }

  private async one(x: VariantState) {
    const cfg = variantConfig(this.base, x.v), seeds = [...ROBUSTNESS.seeds], t0 = Date.now();
    // The robustness cache key carries the library hash (§2.6 "Library hash"; owner 2026-10-22, D1–D10, step 2).
    const build = `${this.env.build_hash}|lib:${LIBRARY_HASH}`;
    const keys = [cacheKey(this.planA, cfg, seeds, build), cacheKey(this.planB, cfg, seeds, build)];
    try {
      const hit = await Promise.all(keys.map((k) => loadCached(k)));
      if (this.cancelled) return;
      const sides = [this.planA, this.planB].map((p, i) => {
        const s = new SeedSet(p, cfg, seeds, this.env, `rob-${x.v.id}-${i ? 'B' : 'A'}`, { lean: true, lanes: seeds.length, gate: this.gate });
        if (hit[i]) s.restore(hit[i]!);
        return s;
      });
      const fresh = sides.filter((s) => !s.restored);
      x.phase = fresh.length ? 'running' : 'cached';
      for (const s of fresh) { this.sets.add(s); s.onChange(() => { x.progress = (sides[0].restored ? 1 : sides[0].state.progress) / 2 + (sides[1].restored ? 1 : sides[1].state.progress) / 2; }); }
      this.emit();
      await Promise.all(fresh.map((s) => s.run()));
      for (const s of fresh) this.sets.delete(s);
      if (this.cancelled) return;
      const err = sides.find((s) => s.state.phase === 'error');
      if (err || !sides[0].model || !sides[1].model) throw new Error(err?.state.message ?? 'no model');
      for (const [i, s] of sides.entries()) if (!s.restored) void saveCached({ key: keys[i], saved_at: new Date().toISOString(), model: s.model!, findings: s.findings, summary: s.summary ?? aggregate(s.model!.records), flow: null, duration: s.duration });
      x.models = [sides[0].model, sides[1].model];
      x.rows = scorecardRows(sides[0].model, sides[1].model);
      if (fresh.length) x.phase = 'done';
      x.progress = 1; x.wall_s = (Date.now() - t0) / 1000;
    } catch (e) {
      if (this.cancelled) return;
      x.phase = 'error'; x.error = e instanceof Error ? e.message : String(e);
    }
    this.tick();
    this.emitResult();
  }
}

/** Wall-clock text: "12 min", "45 s". */
export const durText = (s: number) => (s >= 90 ? `${Math.round(s / 60)} min` : `${Math.max(1, Math.round(s))} s`);
