// What-if controller (spec §11.2; owner 2026-10-20, elements): the variant being edited on the open plan, its tier, and
// its gaze. Tier ≤ 1 ("sight only"): every base seed whose sample store is held is re-gazed in the analysis worker on the
// recorded walks (exact, no seed noise); a seed whose store was dropped is re-run headless with the variant plan
// (identical walks by the gate) and labelled "re-gaze by re-run". Tier 2 ("movement") is never re-gazed: the user asks
// for a re-run (headless, the quick-look seed, labelled — its walks differ from the base's). The base run, its record and
// its store are only read. No DOM (Node-testable with injected ports).
import { averageGaze } from '../gaze/derive';
import { browserPortFactory, gazeRunConfig, runGazeSeed, type GazeRun, type PortFactory } from '../gaze/store';
import type { FromGazeAnalysis, ToGazeAnalysis } from '../analysis/gazeWorker';
import type { GazeOutput, PartialRunConfig, Plan, Variant, VariantEdit } from '@behavior-sim/sim-core';
import { appliedPlanJson, emptyVariant, evaluate, undoEdit, withEdit, type Evaluated } from './model';
import { kvGet, kvPut } from '../runset/kv';
import { jobs } from '../app/jobs';

/** Transport to the gaze analysis worker (browser Worker by default; tests inject one). */
export type GazePortFactory = () => { post: (m: ToGazeAnalysis) => void; onMessage: (cb: (m: FromGazeAnalysis) => void) => void; terminate: () => void };
export const browserGazePort: GazePortFactory = () => {
  const w = new Worker(new URL('../analysis/gazeWorker.entry.ts', import.meta.url), { type: 'module' });
  return {
    post: (m) => w.postMessage(m),
    onMessage: (cb) => {
      w.addEventListener('message', (e) => cb(e.data));
      // A worker that fails to load or throws outside the handler answers with an error, never silence.
      w.addEventListener('error', (e) => { e.preventDefault(); cb({ type: 'error', runId: '', code: 'E_WORKER', message: e.message || 'gaze analysis worker failed' }); });
    },
    terminate: () => w.terminate(),
  };
};

/** How a variant seed's gaze was obtained (shown next to it). */
export type GazeMethod = 're-gaze' | 're-gaze by re-run' | 're-run';
export interface SeedGaze { seed: number; out: GazeOutput; method: GazeMethod; wall_ms: number }
export interface VariantGaze { hash: string; phase: 'idle' | 'running' | 'done' | 'error'; message: string; seeds: Map<number, SeedGaze> }

/** Re-gaze one stored seed in a fresh analysis worker. */
export function regazeSeed(store: ArrayBuffer, variantPlan: Plan, config: PartialRunConfig, variant: Variant, ports: GazePortFactory, signal: AbortSignal, clock: () => number): Promise<SeedGaze & { base_run_id: string }> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error('cancelled')); return; }
    const w = ports(), t0 = clock(), runId = `regaze-${t0}`;
    signal.addEventListener('abort', () => { w.terminate(); reject(new Error('cancelled')); }, { once: true });
    w.onMessage((m) => {
      w.terminate();
      if (m.type === 'gaze') resolve({ seed: NaN, out: m.output, method: 're-gaze', wall_ms: clock() - t0, base_run_id: m.variant.base_run_id });
      else reject(Object.assign(new Error(m.message), { code: m.code }));
    });
    w.post({ type: 'regaze', runId, base_store: store, variant_plan: variantPlan, config, variant: { base: variant.base, edits: variant.edits } });
  });
}

export type Tool = { kind: 'select' } | { kind: 'place'; preset: string };

export class WhatIfCtl {
  variant: Variant;
  ev: Evaluated;
  selected: string | null = null;
  tool: Tool = { kind: 'select' };
  private results = new Map<string, VariantGaze>();
  private listeners = new Set<() => void>();
  private abort: AbortController | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private unsub: () => void;
  private baseHash: string;

  constructor(readonly base: Plan, readonly baseRaw: unknown, readonly config: PartialRunConfig, readonly env: { build_hash?: string; engine?: string }, readonly gazeRun: GazeRun,
    private gazePorts: GazePortFactory = browserGazePort, private simPorts: PortFactory = browserPortFactory, private clock: () => number = () => performance.now(), private debounce_ms = 500) {
    this.variant = emptyVariant(base);
    this.baseHash = this.variant.base.plan_hash;
    this.ev = evaluate(base, this.variant);
    this.unsub = gazeRun.onChange(() => { this.emit(); this.autoGaze(); });
  }

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private emit() { for (const l of this.listeners) l(); }

  /** The applied plan (or the base while the variant does not apply). */
  get shown(): Plan { return this.ev.applied ?? this.base; }
  /** Ids added or changed by the variant (drawn with a halo). */
  changedIds(): Set<string> {
    const out = new Set<string>(), A = new Map(this.base.obstacles.map((o) => [o.id, JSON.stringify(o)]));
    for (const o of this.shown.obstacles) if (A.get(o.id) !== JSON.stringify(o)) out.add(o.id);
    return out;
  }

  setVariant(v: Variant) { this.variant = v; this.ev = evaluate(this.base, v); if (this.selected && !this.shown.obstacles.some((o) => o.id === this.selected)) this.selected = null; this.emit(); this.schedule(); this.autosave(); void this.restoreSaved(); }
  /** Autosave of the variant being edited (UX loop 1, R3e): one per base plan, restored on the next visit. */
  private autosave() { try { globalThis.localStorage?.setItem(`behavior-sim.whatif.autosave.${this.variant.base.plan_hash}`, JSON.stringify(this.variant)); } catch { /* private mode */ } }
  /** The autosaved variant of this base plan, if any (the App applies it once the controller exists). */
  autosaved(): Variant | null { try { const s = globalThis.localStorage?.getItem(`behavior-sim.whatif.autosave.${this.baseHash}`); const v = s ? JSON.parse(s) as Variant : null; return v && v.base?.plan_hash === this.baseHash ? v : null; } catch { return null; } }
  private savedKey(hash: string) { return `whatif|${this.baseHash}|${hash}|${JSON.stringify(this.config)}|${this.env.build_hash ?? ''}`; }
  /** Finished variant results of an earlier session (R3e). */
  private async restoreSaved() {
    const hash = this.ev.hash;
    if (this.results.get(hash)?.seeds.size) return;
    const saved = await kvGet<{ seeds: [number, SeedGaze][] }>(this.savedKey(hash));
    if (!saved?.seeds.length || this.results.get(hash)?.seeds.size) return;
    this.results.set(hash, { hash, phase: 'done', message: 'restored', seeds: new Map(saved.seeds) });
    this.emit();
  }
  edit(e: VariantEdit) { this.setVariant(withEdit(this.variant, e)); }
  undo() { this.setVariant(undoEdit(this.variant)); }
  reset() { this.setVariant({ ...this.variant, edits: [] }); }
  rename(name: string) { this.variant = { ...this.variant, name }; this.emit(); }
  select(id: string | null) { this.selected = id; this.emit(); }
  setTool(t: Tool) { this.tool = t; this.emit(); }

  /** Base seeds with gaze computed (the pairing set). */
  baseSeeds(): number[] { return [...this.gazeRun.outputs.keys()].sort((a, b) => a - b); }
  /** Base gaze over the paired seeds (mean). */
  baseOut(): GazeOutput | null { const s = this.pairedSeeds(); return s.length ? averageGaze(s.map((k) => this.gazeRun.outputs.get(k)!), this.base) : null; }
  /** The current variant's gaze state. */
  result(): VariantGaze | null { return this.results.get(this.ev.hash) ?? null; }
  /** Seeds computed on both sides. */
  pairedSeeds(): number[] { const r = this.result(); return this.baseSeeds().filter((s) => !r || r.seeds.size === 0 || r.seeds.has(s)); }
  /** Variant gaze over the paired seeds (mean); for tier 0, the base's. */
  variantOut(): GazeOutput | null {
    if (this.ev.cls?.sim_tier === 0) return this.baseOut();
    const r = this.result();
    if (!r || !r.seeds.size || !this.ev.applied) return null;
    const seeds = [...r.seeds.keys()].filter((s) => this.gazeRun.outputs.has(s)).sort((a, b) => a - b);
    return seeds.length ? averageGaze(seeds.map((s) => r.seeds.get(s)!.out), this.ev.applied) : null;
  }

  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.abort?.abort(); this.abort = null;
    this.timer = setTimeout(() => { this.timer = null; this.autoGaze(); }, this.debounce_ms);
  }
  /** Tier ≤ 1 with base gaze: re-gaze the base seeds not yet done for this variant. */
  private autoGaze() {
    const cls = this.ev.cls;
    if (!cls || cls.sim_tier !== 1 || !this.ev.applied || this.timer) return;
    const todo = this.baseSeeds().filter((s) => !this.results.get(this.ev.hash)?.seeds.has(s));
    if (todo.length && !this.abort) void this.compute(todo, 'sight');
  }
  /** Tier 2: re-run the quick-look seed headless with the variant plan (new walks). */
  rerun() {
    if (!(this.ev.applied && this.ev.cls && this.ev.cls.sim_tier === 2)) return;
    const hash = this.ev.hash;
    void this.compute([this.baseSeeds()[0] ?? this.config.run?.seed ?? 1], 'move');
    // One job manager (R3a): the variant re-run with its name, progress, ETA and Cancel.
    const people = this.base.targets.filter((t) => t.type === 'desk').length || 20;
    const prog = () => { const m = /(\d+) %/.exec(this.results.get(hash)?.message ?? ''); return this.results.get(hash)?.phase === 'done' ? 1 : m ? Number(m[1]) / 100 : 0; };
    jobs.add({ id: 'whatif', kind: 'whatif', name: `Simulating ${this.variant.name ?? 'the variant'}`, work: people * (this.config.run?.duration_s ?? 43200), progress: prog,
      phase: () => { const r = this.results.get(hash); return r?.phase === 'done' ? 'done' : r?.phase === 'error' ? 'error' : r?.phase === 'idle' ? 'cancelled' : 'running'; },
      cancel: () => { this.abort?.abort(); } });
  }

  private async compute(seeds: number[], kind: 'sight' | 'move') {
    const hash = this.ev.hash, applied = this.ev.applied!, variant = this.variant;
    const r = this.results.get(hash) ?? { hash, phase: 'idle', message: '', seeds: new Map() } as VariantGaze;
    this.results.set(hash, r);
    const abort = new AbortController();
    this.abort = abort;
    r.phase = 'running';
    try {
      for (const seed of seeds) {
        if (abort.signal.aborted) return;
        const store = this.gazeRun.stores.get(seed);
        if (kind === 'sight' && store) {
          r.message = `re-gaze on the recorded walks, seed ${seed}…`; this.emit();
          // The base run's own config (headless, gaze on, this seed): the worker checks its hash against the store's.
          const g = await regazeSeed(store, applied, gazeRunConfig(this.config, seed), variant, this.gazePorts, abort.signal, this.clock);
          r.seeds.set(seed, { ...g, seed });
        } else {
          const t0 = this.clock();
          r.message = `${kind === 'sight' ? 're-gaze by re-run' : 're-run'} (headless, seed ${seed})…`; this.emit();
          const out = await runGazeSeed(appliedPlanJson(this.baseRaw, applied), this.config, seed, this.env, (f) => { r.message = `${kind === 'sight' ? 're-gaze by re-run' : 're-run'} (headless, seed ${seed}): ${Math.round(100 * f)} %`; this.emit(); }, abort.signal, this.simPorts);
          r.seeds.set(seed, { seed, out, method: kind === 'sight' ? 're-gaze by re-run' : 're-run', wall_ms: this.clock() - t0 });
        }
        this.emit();
      }
      r.phase = 'done'; r.message = '';
      void kvPut(this.savedKey(hash), { seeds: [...r.seeds.entries()] });
    } catch (e) {
      if (abort.signal.aborted) { r.phase = r.seeds.size ? 'done' : 'idle'; r.message = ''; return; }
      r.phase = 'error'; r.message = e instanceof Error ? e.message : String(e);
    } finally {
      if (this.abort === abort) this.abort = null;
      this.emit();
    }
  }

  dispose() { this.abort?.abort(); if (this.timer) clearTimeout(this.timer); this.unsub(); this.listeners.clear(); }
}
