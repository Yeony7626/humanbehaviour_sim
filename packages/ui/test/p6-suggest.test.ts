// P6 suggest layouts gate, UI side (spec §13 P6 "Layout generator and suggest layouts": suggest.ranking_hand_order,
// suggest.use_layout_exact_edits; contract §6 "layout generator" (ui), §11.2 "Suggested layouts as variants", §11.4.4–11.4.7;
// tolerances §12 "Suggest ranking: paired Δ and CI vs hand values ≤ 1e-12 relative", "… ranking order, 'use this layout'
// edit list … exact"). The four layout.* lines are packages/sim-core/test/p6-layout.test.ts.
// Gate-author file (test agent): the coding agent builds against it and may not edit it or `fixtures/layout/*`.
//
// API assumed (files from spec §6 / §14 S1, ui/src/whatif/suggest/{run,rank,record}.ts; names and shapes beyond §6 are the
// gate author's, recorded in the report):
//   rank.ts
//     type SuggestCard = Pick<Problem, 'id' | 'rooms' | 'pin' | 'level' | 'desks' | 'score' | 'code'> (derive.ts Problem fields;
//       score = person-s a day, null = unquantified)
//     type SeedScore = { cards: SuggestCard[]; exposure: number | null }   // exposure = §11.1 E "in view" passer share,
//       mean over the space's targets, for that seed
//     type ScoredCandidate = { id: string; index: number; per_seed: Record<string, SeedScore> }   // keys: seed numbers
//     rankCandidates(scored: ScoredCandidate[], opts: { tag: ProgrammeTag; R: string[]; plan: Plan; seeds: number[];
//       base: Record<string, SeedScore> }) → Ranked[]
//       — uses only opts.seeds; a card is relevant iff a rooms[].id ∈ R, or its pin, or a desks[] point lies in a room of R
//       (rooms of opts.plan); §11.4.5 order; Ranked in rank order:
//     type Ranked = { id; index; rank: number (1-based); S: number (mean over opts.seeds of Σ relevant quantified scores);
//       U: number; code_failure: boolean; exposure: number | null; vs_base: { n; mean; ci } (paired Δ candidate − base of S,
//       §11.2 95 % CI; ci not checked at n = 1); vs_next?: { n; mean; ci; within_noise: boolean } on rank 1 only
//       (S(rank 1) − S(rank 2), within_noise = the CI contains 0) }
//   record.ts
//     suggestionRecord(key: { base_plan_hash, config_hash, build_hash, seeds, space, opts }, body: { candidates, ranked,
//       assumptions }) → { record_hash: string; bytes: Uint8Array }
//       — record_hash = SHA-256 hex of canonical JSON of { suggest_version: "1.0", ...key } (§11.4.6)
//     useLayout(base: Plan, result: SuggestResult, rank: number /* 1-based in result.final */) →
//       { variant: Variant; origin: { suggest: { space, candidate_id, kit, rank, record_hash } } }   — "Use this layout"
//   run.ts
//     runSuggest(base: SuggestBase, space: SpaceRef, opts: { max_candidates?, replace_drawn? }, deps: SuggestDeps)
//       → Promise<SuggestResult>
//     SuggestBase = { plan: Plan; stated: unknown /* rawPlan */; quick_seed: number; seeds: number[]; config_hash: string;
//       build_hash: string; scores: Record<string, SeedScore> /* the base runs, reused, never re-run */ }
//     SuggestDeps = { score(applied: Plan, seed: number, signal?: AbortSignal): Promise<SeedScore> } — one candidate run and
//       its diagnosis (production: a headless run + derive.ts); the test's double only records the call
//     SuggestResult = { candidates: LayoutCandidate[] (= generateLayouts(base.stated, space, opts).candidates);
//       screening: Ranked[]; final: Ranked[]; record: { record_hash; bytes } }
//   The variant store is whatif/model.ts saveVariant / deleteVariant (IndexedDB) and the What-if autosave in localStorage.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyVariant, canonicalJson, classifyVariant, generateLayouts, hashOf, loadPlan, variantHash,
  type LoaderError, type Plan,
} from '@behavior-sim/sim-core';
import { rankCandidates } from '../src/whatif/suggest/rank';
import { suggestionRecord, useLayout } from '../src/whatif/suggest/record';
import { runSuggest } from '../src/whatif/suggest/run';

// Variant-store spies: any save or delete of a variant is recorded.
const STORE = vi.hoisted(() => ({ saves: 0, deletes: 0, local: [] as string[] }));
vi.mock('../src/whatif/model', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/whatif/model')>();
  return {
    ...m,
    saveVariant: async (...a: Parameters<typeof m.saveVariant>) => { STORE.saves++; return m.saveVariant(...a); },
    deleteVariant: async (...a: Parameters<typeof m.deleteVariant>) => { STORE.deletes++; return m.deleteVariant(...a); },
  };
});

const HERE = import.meta.url;
const fx = (rel: string): any => JSON.parse(readFileSync(new URL(`../../../fixtures/${rel}`, HERE), 'utf8'));
const ROOMS = fx('layout/rooms.json');
const SET = fx('layout/scored-set.json');
const M = SET.meta;
const isErrors = (r: unknown): r is LoaderError[] => Array.isArray(r);
const errText = (r: unknown) => (isErrors(r) ? r.map((e) => `${e.code} ${e.message}`).join('; ') : '');
function load(json: unknown): Plan {
  const p = loadPlan(structuredClone(json));
  if (isErrors(p)) throw new Error(`loader rejected: ${errText(p)}`);
  return p as Plan;
}
const relClose = (got: number, exp: number) => Math.abs(got - exp) <= 1e-12 * Math.abs(exp);
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const ids = (r: { id: string }[]) => r.map((x) => x.id);
function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') { Object.values(o as object).forEach(deepFreeze); Object.freeze(o); }
  return o;
}

describe('P6 suggest layouts, UI (spec §13 P6 Layout generator and suggest layouts)', () => {
  const plan = load(ROOMS);
  beforeEach(() => { STORE.saves = 0; STORE.deletes = 0; STORE.local = []; });

  it('suggest.ranking_hand_order', () => {
    const opts = (seeds: number[], tag = M.tag) => ({ tag, R: M.R, plan, seeds, base: structuredClone(SET.base.per_seed) });
    // Screening: every candidate on the quick-look seed only.
    const screening = rankCandidates(structuredClone(SET.candidates), opts([M.quick_seed]));
    expect(ids(screening), `screening order (${M.screening.hand})`).toEqual(M.screening.order);
    expect(ids(screening).slice(0, 3), 'screening top 3').toEqual(M.screening.top3);
    expect(screening.map((r) => r.rank), 'ranks 1..6').toEqual([1, 2, 3, 4, 5, 6]);
    for (const r of screening) {
      expect(r.S, `${r.id}: screening S (relevant quantified cards only)`).toBe(M.screening.S[r.id]);
      expect(r.U, `${r.id}: screening U (relevant unquantified cards)`).toBe(M.screening.U[r.id]);
      expect(r.code_failure, `${r.id}: code failure`).toBe(r.id === 'lay-op-1');
      expect(r.index, `${r.id}: candidate index`).toBe(SET.candidates.find((c: any) => c.id === r.id).index);
      expect(r.vs_base.n, `${r.id}: screening pairs 1 seed`).toBe(1);
    }
    // Exposure decides only for exposure-sensitive spaces.
    const meeting = rankCandidates(structuredClone(SET.candidates), opts([M.quick_seed], M.screening.not_sensitive.tag));
    expect(ids(meeting), `not exposure-sensitive (${M.screening.not_sensitive.hand})`).toEqual(M.screening.not_sensitive.order);
    // Final: the screening top 3 on the base seed list.
    const top3 = SET.candidates.filter((c: any) => M.screening.top3.includes(c.id));
    const final = rankCandidates(structuredClone(top3), opts(M.seeds));
    expect(ids(final), `final order (${M.final.hand})`).toEqual(M.final.order);
    for (const r of final) {
      const e = M.final.vs_base[r.id];
      expect(r.S, `${r.id}: final S`).toBe(M.final.S[r.id]);
      expect(r.vs_base.n, `${r.id}: paired seeds`).toBe(e.n);
      expect(relClose(r.vs_base.mean, e.mean), `${r.id}: paired Δ ${r.vs_base.mean} vs hand ${e.mean}`).toBe(true);
      expect(relClose(r.vs_base.ci, e.ci), `${r.id}: CI half-width ${r.vs_base.ci} vs hand ${e.ci} (${e.hand})`).toBe(true);
    }
    const t2 = M.final.top2, v = final[0].vs_next!;
    expect(v, 'rank 1 carries the rank 1 − rank 2 comparison').toBeDefined();
    expect([final[0].id, final[1].id]).toEqual(t2.ids);
    expect(v.n).toBe(t2.n);
    expect(relClose(v.mean, t2.mean), `rank 1 − rank 2 Δ ${v.mean} vs hand ${t2.mean}`).toBe(true);
    expect(relClose(v.ci, t2.ci), `rank 1 − rank 2 CI ${v.ci} vs hand ${t2.ci} (${t2.hand})`).toBe(true);
    expect(v.within_noise, 'top two within noise').toBe(t2.within_noise);
    // Pure: same input twice ⇒ the same ranking bytes; the suggestion record bytes are equal.
    expect(canonicalJson(rankCandidates(structuredClone(top3), opts(M.seeds))) === canonicalJson(final), 'ranking repeatable').toBe(true);
    const body = () => ({ candidates: structuredClone(top3), ranked: ids(final), assumptions: ['kit sizes and clearances (A)'] });
    const r1 = suggestionRecord(structuredClone(M.record.key), body());
    const r2 = suggestionRecord(structuredClone(M.record.key), body());
    expect(r1.bytes.length, 'record has bytes').toBeGreaterThan(0);
    expect(Buffer.from(r1.bytes).equals(Buffer.from(r2.bytes)), 'same input twice ⇒ equal record bytes').toBe(true);
    expect(r1.record_hash, `record_hash (${M.record.hand})`).toBe(sha(canonicalJson({ suggest_version: '1.0', ...M.record.key })));
    expect(r1.record_hash).toBe(r2.record_hash);
    const other = suggestionRecord({ ...structuredClone(M.record.key), seeds: [1, 2, 3, 4] }, body());
    expect(other.record_hash === r1.record_hash, 'another seed list is another record').toBe(false);
  });

  it('suggest.use_layout_exact_edits', async () => {
    const space = { kind: 'room' as const, id: 'op' };
    const sopts = { max_candidates: 6 };
    const stated = deepFreeze(structuredClone(ROOMS));
    const rawBefore = canonicalJson(stated);
    const baseHash = hashOf(plan);
    const QUICK = 1, SEEDS = [1, 2, 3, 4, 5];
    // The candidates the driver must run (deterministic generator, §11.4.7), identified by their applied plan.
    const cands = (generateLayouts as any)(structuredClone(ROOMS), space, sopts).candidates as any[];
    expect(cands.length, 'op has candidates').toBeGreaterThan(0);
    const byHash = new Map<string, number>();
    cands.forEach((c, k) => {
      const a = applyVariant(plan, { variant_version: '1.0', id: c.id, base: { plan_id: plan.id, plan_hash: baseHash }, edits: c.edits } as any, structuredClone(ROOMS));
      if (isErrors(a)) throw new Error(`${c.id}: ${errText(a)}`);
      byHash.set(hashOf(a as Plan), k);
    });
    // Scores: on the quick seed a higher index is better (S falls by 5 min per index); on the other seeds it is the reverse,
    // so a driver that screened on more than the quick seed would pick other finalists.
    const card = (S: number) => ({ id: 'crowd-op', kind: 'rooms', rooms: [{ id: 'op', role: 'selected' }], pin: [6, 4], level: 'L00', desks: [], score: S, code: false });
    const calls: { k: number; seed: number }[] = [];
    const deps = {
      score: async (applied: Plan, seed: number) => {
        const k = byHash.get(hashOf(applied)) ?? (hashOf(applied) === baseHash ? -1 : -2);
        calls.push({ k, seed });
        const S = seed === QUICK ? 6000 - 300 * Math.max(k, 0) : 3000 + 300 * Math.max(k, 0);
        return { cards: [card(S)], exposure: 0.2 };
      },
    };
    const baseScores = Object.fromEntries(SEEDS.map((s) => [String(s), { cards: [card(4000)], exposure: 0.2 }]));
    const local: Record<string, string> = {};
    vi.stubGlobal('localStorage', { getItem: (k: string) => local[k] ?? null, setItem: (k: string, v: string) => { STORE.local.push(k); local[k] = v; }, removeItem: (k: string) => { STORE.local.push(k); delete local[k]; } });
    try {
      const base = { plan, stated, quick_seed: QUICK, seeds: [...SEEDS], config_hash: 'config-hash-1', build_hash: 'build-hash-1', scores: baseScores };
      const result = await runSuggest(base as any, space, sopts, deps as any);
      // Never auto-applied: before "use this layout", rawPlan and the variant store are unchanged.
      expect(canonicalJson(stated) === rawBefore, 'rawPlan unchanged by the suggestion run').toBe(true);
      expect(hashOf(plan), 'base plan unchanged').toBe(baseHash);
      expect(STORE.saves + STORE.deletes, 'no variant saved or deleted by the suggestion run').toBe(0);
      expect(STORE.local.filter((k) => k.includes('whatif')), 'no What-if autosave written by the suggestion run').toEqual([]);
      expect(canonicalJson(result.candidates) === canonicalJson(cands), 'the run uses the generator candidates unchanged').toBe(true);
      // The run driver: base never re-run; every candidate screened once on the quick-look seed; the top 3 on exactly the
      // base seed list (the quick-look seed may be reused from screening).
      expect(calls.filter((c) => c.k === -1), 'the base is never re-run').toEqual([]);
      expect(calls.filter((c) => c.k === -2), 'every run is of a candidate').toEqual([]);
      const m = cands.length, finalists = new Set([...Array(m).keys()].slice(Math.max(0, m - 3)));
      for (let k = 0; k < m; k++) {
        const seeds = calls.filter((c) => c.k === k).map((c) => c.seed).sort((a, b) => a - b);
        if (!finalists.has(k)) { expect(seeds, `candidate ${k}: screened on the quick-look seed only`).toEqual([QUICK]); continue; }
        expect([...new Set(seeds)], `finalist ${k}: runs exactly the base seed list`).toEqual(SEEDS);
        for (const s of SEEDS.filter((s) => s !== QUICK)) expect(seeds.filter((x) => x === s).length, `finalist ${k}: seed ${s} once`).toBe(1);
        expect(seeds.filter((x) => x === QUICK).length, `finalist ${k}: quick-look seed run once (or reused)`).toBeLessThanOrEqual(2);
      }
      expect(ids(result.screening).length, 'screening ranks every candidate').toBe(m);
      expect(new Set(ids(result.final)), 'final = the screening top 3').toEqual(new Set([...finalists].map((k) => cands[k].id)));
      expect(new Set(ids(result.screening).slice(0, 3)), 'screening top 3 on the quick-look seed').toEqual(new Set([...finalists].map((k) => cands[k].id)));
      // "Use this layout" on rank k: a variant whose edits deep-equal candidate k's, hashed as any variant.
      for (let k = 1; k <= Math.min(3, result.final.length); k++) {
        const cand = result.candidates.find((c: any) => c.id === result.final[k - 1].id)!;
        const { variant, origin } = useLayout(plan, result, k);
        expect(variant.edits, `rank ${k}: edits = candidate ${cand.id}'s`).toEqual(cand.edits);
        expect(variant.variant_version).toBe('1.0');
        expect(variant.base.plan_hash, `rank ${k}: base plan_hash`).toBe(baseHash);
        expect(variantHash(variant), `rank ${k}: variant_hash`).toBe(sha(canonicalJson({ base_plan_hash: baseHash, edits: cand.edits })));
        expect(origin.suggest, `rank ${k}: origin.suggest`).toEqual({ space, candidate_id: cand.id, kit: cand.kit, rank: k, record_hash: result.record.record_hash });
        const applied = applyVariant(plan, variant, structuredClone(ROOMS));
        expect(isErrors(applied), `rank ${k}: an ordinary variant that applies (${errText(applied)})`).toBe(false);
        expect(classifyVariant(plan, applied as Plan).sim_tier, `rank ${k}: tier-2 variant`).toBe(2);
      }
      expect(canonicalJson(stated) === rawBefore, 'rawPlan unchanged by "use this layout"').toBe(true);
      expect(result.record.record_hash, 'suggestion record key').toBe(sha(canonicalJson({ suggest_version: '1.0', base_plan_hash: baseHash, config_hash: 'config-hash-1', build_hash: 'build-hash-1', seeds: SEEDS, space, opts: sopts })));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
