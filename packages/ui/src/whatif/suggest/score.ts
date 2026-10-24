// Production scoring for Suggest layouts (spec §11.4.4): one candidate run = a headless run of the applied plan on one
// seed (a lean 1-seed set) and its diagnosis (derive.ts), plus, for an exposure-sensitive space, the gaze pass of that
// seed for E. The base's per-seed cards come from its existing runs (never re-run). Candidate runs are cached in
// IndexedDB by applied plan.hash + config hash + build hash + seed, so a repeated suggestion re-uses them.
import { configHash, hashOf, resolveConfig, type GazeOutput, type PartialRunConfig, type Plan } from '@behavior-sim/sim-core';
import { SeedSet } from '../../app/design/seedSet';
import { buildModel, type DesignModel } from '../../app/design/model';
import { findings as deriveFindings } from '../../app/design/findings';
import { diagnose, type Problem } from '../../app/diagnosis/derive';
import { exposureRows } from '../../gaze/derive';
import { runGazeSeedWithStore } from '../../gaze/store';
import { kvGet, kvPut } from '../../runset/kv';
import { EXPOSURE_SENSITIVE, type SeedScore, type SuggestCard } from './rank';
import type { SuggestDeps } from './run';
import type { ProgrammeTag } from '@behavior-sim/sim-core';

/** A ranking card plus what the result cards show. */
export type ScoreCard = SuggestCard & { title: string; exact: boolean };
const EXACT = /^exact/;

export function cardOf(p: Problem): ScoreCard {
  return { id: p.id, rooms: p.rooms.map((r) => ({ id: r.id })), pin: p.pin, level: p.level, desks: p.desks, score: p.score, code: p.code, title: p.title, exact: EXACT.test(p.seeds) };
}

/** E of a space: the mean over its desk targets (cellular / meeting: the room mean) of the passers "in view" per 100 person-h. */
export function exposureOf(out: GazeOutput | null | undefined, plan: Plan, roomId: string): number | null {
  const room = plan.rooms.find((r) => r.id === roomId);
  const l = out?.levels.find((x) => x.id === room?.level);
  if (!room || !l) return null;
  const rows = exposureRows(l, plan).filter((r) => r.room === roomId);
  return rows.length ? rows.reduce((s, r) => s + r.passersInView, 0) / rows.length : null;
}

/** Per seed of a run set's model: the cards of that seed's model alone (findings of the full set, as variantCards.ts). */
export function seedScoresOf(model: DesignModel, name: string, gaze: (seed: number) => GazeOutput | null | undefined, roomId: string): Record<string, SeedScore> {
  const out: Record<string, SeedScore> = {};
  const fs = deriveFindings(model);
  model.runs.forEach((run, i) => {
    const rec = model.records[i];
    if (!rec) return;
    const one = buildModel(model.plan, model.config, model.static, [run], [rec]);
    out[String(rec.seed)] = { cards: diagnose({ model: one, findings: fs, name }).problems.map(cardOf), exposure: exposureOf(gaze(rec.seed), model.plan, roomId) };
  });
  return out;
}

/**
 * The production `deps.score`: `statedOf(applied)` gives the stated file of a candidate's applied plan (the suggest
 * panel maps plan.hash → applyEditsStated(rawPlan, candidate.edits)).
 */
export function headlessScore(opts: { config: PartialRunConfig; env: { build_hash?: string; engine?: string }; roomId: string; tag: ProgrammeTag; statedOf: (applied: Plan) => unknown; onSeedProgress?: (f: number) => void }): SuggestDeps['score'] {
  const sensitive = EXPOSURE_SENSITIVE.includes(opts.tag);
  const ch = configHash(resolveConfig(structuredClone(opts.config)));
  return async (applied, seed, signal) => {
    const key = `suggest-run|${hashOf(applied)}|${ch}|${opts.env.build_hash ?? ''}|${seed}|${opts.roomId}|${sensitive ? 'E' : '-'}`;
    const hit = await kvGet<SeedScore>(key);
    if (hit) return hit;
    const raw = opts.statedOf(applied);
    const cfg: PartialRunConfig = { ...opts.config, run: { ...opts.config.run!, seed } };
    const set = new SeedSet(raw, cfg, [seed], opts.env, 'suggest', { lean: true });
    const stop = () => set.cancel();
    signal?.addEventListener('abort', stop);
    if (opts.onSeedProgress) set.onChange(() => opts.onSeedProgress!(set.state.progress));
    try {
      const gazeP = sensitive ? runGazeSeedWithStore(raw, cfg, seed, opts.env, () => {}, signal ?? new AbortController().signal).then((r) => r.output, () => null) : Promise.resolve(null);
      await set.run();
      if (signal?.aborted) throw new Error('cancelled');
      if (!set.model) throw new Error(set.state.message || 'run failed');
      const g = await gazeP;
      const score: SeedScore = { cards: diagnose({ model: set.model, findings: set.findings, name: 'suggestion' }).problems.map(cardOf), exposure: exposureOf(g, set.model.plan, opts.roomId) };
      void kvPut(key, score);
      return score;
    } finally { signal?.removeEventListener('abort', stop); }
  };
}
