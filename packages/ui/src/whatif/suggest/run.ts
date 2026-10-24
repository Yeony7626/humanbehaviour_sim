// Suggest-layouts run driver (spec §11.4.4; owner 2026-10-22, suggest layouts). Screening: every candidate on the base
// quick-look seed. Final: the screening top 3 on exactly the base run set's seed list (the quick-look run is reused).
// The base runs are reused, never re-run. Nothing is applied or saved: the stated plan and the variant store are left
// alone until the user picks "Use this layout".
import { applyVariant, generateLayouts, hashOf, isPassable, variantHash, type LayoutCandidate, type LayoutOpts, type Plan, type SpaceRef } from '@behavior-sim/sim-core';
import { rankCandidates, relevantRooms, seedS, type Ranked, type ScoredCandidate, type SeedScore } from './rank';
import { suggestionRecord, type SuggestRecord } from './record';
import { setStages } from '../../fidelity/stages';

export interface SuggestBase {
  plan: Plan;
  /** The stated file (rawPlan); never modified. */ stated: unknown;
  quick_seed: number; seeds: number[]; config_hash: string; build_hash: string;
  /** The base runs, per seed (reused, never re-run). */ scores: Record<string, SeedScore>;
  /** Finalists run on the seed list (fidelity dial, §2.8): Draft 0 = screening only; default 3 (Standard, Thorough). */ finalists?: number;
}
export interface SuggestProgress { phase: 'screening' | 'final'; done: number; total: number; runs_left: number }
export interface SuggestDeps {
  /** One candidate run and its diagnosis (production: a headless run + derive.ts). */
  score(applied: Plan, seed: number, signal?: AbortSignal): Promise<SeedScore>;
  signal?: AbortSignal;
  onProgress?: (p: SuggestProgress) => void;
  /** A final stage published (§11.6): the finalists ranked on the first k seeds of the list, recomputed in place. */
  onStage?: (s: SuggestStage) => void;
}
/** A ranking stage: stage 1 = the screening (quick-look seed), then the finalists on the first k seeds (3, 5, 10). */
export interface SuggestStage { k: number; ranked: Ranked[] }
export interface SuggestResult {
  candidates: LayoutCandidate[];
  screening: Ranked[];
  final: Ranked[];
  record: SuggestRecord;
  /** "complete", or cancelled: what finished is shown, labelled "screened on 1 seed". */
  status: 'complete' | 'cancelled';
  R: string[];
  /** Per candidate id: applied plan hash and the per-seed scores that ran. */
  runs: Record<string, { plan_hash: string; per_seed: Record<string, SeedScore> }>;
  notes: string[];
  /** Rank 1 at each stage reached, ascending k (§11.6). */
  stages: { k: number; rank1: string | null }[];
  /** Rank 1 changed between two consecutive stages (§11.6, sticky): the header flag. */
  unstable: { between: [number, number]; text: string } | null;
}

export const SUGGEST_ASSUMPTIONS = [
  'kit sizes and clearances (A)',
  'the diagnosis trip rates (derive.ts; library Vals, §11.5)',
  'desk policy and preset of the base run set',
  'seat attraction and grouping not simulated yet (Layer 1): the ranking sees movement, crowding, queues and exposure only',
];

/** Runs the job will make: k screening runs, then 3 finalists × (N − 1) further seeds (the quick-look run is reused). */
export function suggestRunCount(k: number, seeds: readonly number[], quick: number, finalists = 3): { screening: number; final: number } {
  const further = seeds.filter((s) => s !== quick).length + (seeds.includes(quick) ? 0 : 1);
  return { screening: k, final: Math.min(finalists, k) * further };
}

export async function runSuggest(base: SuggestBase, space: SpaceRef, opts: LayoutOpts, deps: SuggestDeps): Promise<SuggestResult> {
  const gen = generateLayouts(base.stated, space, opts);
  const candidates = gen.candidates;
  const room = base.plan.rooms.find((r) => r.id === space.id);
  const R = relevantRooms(base.plan, space.id, isPassable);
  const baseHash = hashOf(base.plan);
  const applied = candidates.map((c) => {
    const a = applyVariant(base.plan, { variant_version: '1.0', id: c.id, base: { plan_id: base.plan.id, plan_hash: baseHash }, edits: c.edits as never }, base.stated);
    if (Array.isArray(a)) throw new Error(`${c.id}: ${a.map((e) => e.code).join(', ')}`);
    return a;
  });
  const runs: SuggestResult['runs'] = Object.fromEntries(candidates.map((c, k) => [c.id, { plan_hash: hashOf(applied[k]), per_seed: {} }]));
  const run = async (k: number, seed: number): Promise<SeedScore> => {
    const per = runs[candidates[k].id].per_seed;
    if (!per[String(seed)]) per[String(seed)] = await deps.score(applied[k], seed, deps.signal);
    return per[String(seed)];
  };
  const tag = room?.tag ?? 'other';
  const nFinal = Math.max(0, base.finalists ?? 3);
  const count = suggestRunCount(candidates.length, base.seeds, base.quick_seed, nFinal);
  let left = count.screening + count.final;
  const cancelled = () => deps.signal?.aborted === true;
  let status: SuggestResult['status'] = 'complete';

  // Screening: 1 seed = the base quick-look seed.
  const scored: ScoredCandidate[] = [];
  for (let k = 0; k < candidates.length; k++) {
    if (cancelled()) { status = 'cancelled'; break; }
    try { await run(k, base.quick_seed); } catch (e) { if (cancelled()) { status = 'cancelled'; break; } throw e; }
    scored.push({ id: candidates[k].id, index: k, per_seed: { [String(base.quick_seed)]: runs[candidates[k].id].per_seed[String(base.quick_seed)] } });
    left--;
    deps.onProgress?.({ phase: 'screening', done: k + 1, total: candidates.length, runs_left: left });
  }
  const screening = rankCandidates(scored, { tag, R, plan: base.plan, seeds: [base.quick_seed], base: base.scores });

  // Final: the top 3 (the level's finalists) on exactly the base seed list, seed by seed, so the ranking is recomputed
  // at each stage of the list (fidelity dial §11.6: 3 → 5 → 10 on the finalists; stage 1 is the screening).
  let final: Ranked[] = [];
  const stages: SuggestResult['stages'] = status === 'complete' || screening.length ? [{ k: 1, rank1: screening[0]?.id ?? null }] : [];
  if (status === 'complete' && nFinal > 0) {
    const top = screening.slice(0, nFinal);
    const per = new Map(top.map((t) => [t.id, {} as Record<string, SeedScore>]));
    const ks = setStages(base.seeds.length).filter((k) => k > 1);
    const scoredOn = (seeds: readonly number[]): ScoredCandidate[] => top.map((t) => ({ id: t.id, index: t.index, per_seed: Object.fromEntries(seeds.map((s) => [String(s), per.get(t.id)![String(s)]])) }));
    let done = 0;
    outer: for (let i = 0; i < base.seeds.length; i++) {
      const s = base.seeds[i];
      for (const t of top) {
        if (cancelled()) { status = 'cancelled'; break outer; }
        const reused = !!runs[t.id].per_seed[String(s)];
        try { per.get(t.id)![String(s)] = await run(t.index, s); } catch (e) { if (cancelled()) { status = 'cancelled'; break outer; } throw e; }
        if (!reused) { left--; done++; deps.onProgress?.({ phase: 'final', done, total: count.final, runs_left: left }); }
      }
      const k = i + 1;
      if (ks.includes(k)) {
        const seedsK = base.seeds.slice(0, k), ranked = rankCandidates(scoredOn(seedsK), { tag, R, plan: base.plan, seeds: seedsK, base: base.scores });
        stages.push({ k, rank1: ranked[0]?.id ?? null });
        if (k === base.seeds.length) final = ranked; else deps.onStage?.({ k, ranked });
      }
    }
    if (status === 'complete' && !final.length) final = rankCandidates(scoredOn(base.seeds), { tag, R, plan: base.plan, seeds: base.seeds, base: base.scores });
  }
  let unstable: SuggestResult['unstable'] = null;
  for (let i = 1; i < stages.length && !unstable; i++) if (stages[i - 1].rank1 && stages[i].rank1 && stages[i - 1].rank1 !== stages[i].rank1) unstable = { between: [stages[i - 1].k, stages[i].k], text: `unstable: rank 1 changed between ${stages[i - 1].k} and ${stages[i].k} days` };

  const record = suggestionRecord(
    { base_plan_hash: baseHash, config_hash: base.config_hash, build_hash: base.build_hash, seeds: base.seeds, space, opts: opts as Record<string, unknown> },
    {
      candidates: candidates.map((c, k) => {
        const r = final.find((x) => x.id === c.id) ?? screening.find((x) => x.id === c.id);
        const per = runs[c.id].per_seed;
        const per_seed_S = Object.fromEntries(Object.keys(per).sort((a, b) => Number(a) - Number(b)).map((s) => [s, seedS(per[s], { R, plan: base.plan })]));
        return { id: c.id, variant_hash: variantHash({ base: { plan_id: base.plan.id, plan_hash: baseHash }, edits: c.edits as never }), plan_hash: runs[c.id].plan_hash, per_seed_S, S: r?.S ?? null, U: r?.U ?? null, exposure: r?.exposure ?? null, index: k };
      }),
      ranked: (final.length ? final : screening).map((r) => r.id),
      status,
      assumptions: SUGGEST_ASSUMPTIONS,
    },
  );
  return { candidates, screening, final, record, status, R, runs, notes: gen.notes, stages, unstable };
}
