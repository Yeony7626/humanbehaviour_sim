// Suggest-layouts ranking (spec §11.4.5; owner 2026-10-22, suggest layouts). A pure function of the numbers: no run, no
// clock, no randomness. Noise is shown (paired Δ and CI, §11.2) and never reorders.
import { LIBRARY, pointInPolygon, roomGroups, type Plan, type ProgrammeTag, type Pt } from '@behavior-sim/sim-core';
import { tQuantile } from '../../runset/aggregate';
import type { Problem } from '../../app/diagnosis/derive';

/** The diagnosis-card fields the ranking reads (derive.ts `Problem`); score = person-s a day, null = unquantified. */
export type SuggestCard = Pick<Problem, 'id' | 'level' | 'score' | 'code'> & { rooms: { id: string }[]; pin: Pt; desks: { level: string; point: Pt }[] };
/** One seed of one plan: its diagnosis cards and the mean §11.1 E "in view" passer share over the space's targets. */
export interface SeedScore { cards: SuggestCard[]; exposure: number | null }
export interface ScoredCandidate { id: string; index: number; per_seed: Record<string, SeedScore> }
export interface Paired { n: number; mean: number; ci: number }
export interface Ranked {
  id: string; index: number; rank: number;
  /** Mean over the seeds of Σ relevant quantified scores [person-s a day]. */ S: number;
  /** Relevant unquantified cards (distinct ids over the seeds). */ U: number;
  code_failure: boolean;
  /** Mean over the seeds of the exposure (null = none). */ exposure: number | null;
  /** Paired Δ (candidate − base) of S per seed; ci = the §11.2 95 % half-width (NaN at n = 1). */ vs_base: Paired;
  /** Rank 1 only: S(rank 1) − S(rank 2), paired by seed; within_noise = the CI contains 0. */ vs_next?: Paired & { within_noise: boolean };
}
export interface RankOpts { tag: ProgrammeTag; R: string[]; plan: Plan; seeds: number[]; base: Record<string, SeedScore> }

/** Exposure-sensitive spaces (§11.4.5 rule 4): read from the library `exposure` field from step 3 (§11.4 S3): open-plan,
 *  cellular, wc and the residential unit. */
export const EXPOSURE_SENSITIVE: readonly ProgrammeTag[] = LIBRARY.entries.flatMap((e) => e.what_where.spaces.filter((x) => x.tag !== null && x.exposure === 'sensitive').map((x) => x.tag!));

/**
 * The relevant set R (§11.4.5): the space ∪ the rooms one passable threshold away on the same level, plus the rooms of
 * the other stops of a vertical link that stops in the space. `outside` is not a room.
 */
export function relevantRooms(plan: Plan, spaceId: string, isPassable: (d: Plan['doors'][number]) => boolean): string[] {
  const room = plan.rooms.find((r) => r.id === spaceId);
  if (!room) return [spaceId];
  const out = new Set<string>([spaceId]);
  // Step 3 (§11.4 S3): only neighbours whose access groups meet the space's groups (every class room shares `staff`).
  const g = roomGroups(room), meets = (id: string) => { const q = plan.rooms.find((x) => x.id === id); return !!q && roomGroups(q).some((x) => g.includes(x)); };
  for (const d of plan.doors) if (d.level === room.level && d.rooms.includes(spaceId) && isPassable(d)) for (const r of d.rooms) if (r !== 'outside' && (r === spaceId || meets(r))) out.add(r);
  for (const v of plan.vertical_links) if (v.stops.some((s) => s.room === spaceId)) for (const s of v.stops) out.add(s.room);
  return [...out];
}

export function isRelevant(c: SuggestCard, o: Pick<RankOpts, 'R' | 'plan'>): boolean {
  const inR = (level: string, p: Pt) => o.plan.rooms.some((r) => o.R.includes(r.id) && r.level === level && pointInPolygon(p, r.polygon));
  return c.rooms.some((r) => o.R.includes(r.id)) || (!!c.pin && inR(c.level, c.pin)) || c.desks.some((d) => inR(d.level, d.point));
}
/** S(c, s): Σ relevant quantified scores of one seed. */
export function seedS(s: SeedScore, o: Pick<RankOpts, 'R' | 'plan'>): number {
  return s.cards.filter((c) => c.score !== null && isRelevant(c, o)).reduce((a, c) => a + (c.score as number), 0);
}
/** Paired Δ a − b per seed: mean, and the §11.2 CI half-width t₀.₉₇₅,N−1 × s_Δ ÷ √N (NaN at N = 1). */
export function paired(a: readonly number[], b: readonly number[]): Paired {
  const d = a.map((x, i) => x - b[i]), n = d.length;
  const mean = n ? d.reduce((s, x) => s + x, 0) / n : NaN;
  if (n < 2) return { n, mean, ci: NaN };
  const sd = Math.sqrt(d.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1));
  return { n, mean, ci: (tQuantile(0.975, n - 1) * sd) / Math.sqrt(n) };
}
const r2 = (x: number) => Math.round(x * 100) / 100;

/** §11.4.5 order: no code failure first; round(S / 60) ascending; U ascending; exposure (sensitive spaces, 0.01) ascending; index. */
export function rankCandidates(scored: readonly ScoredCandidate[], o: RankOpts): Ranked[] {
  const seeds = o.seeds;
  const baseS = seeds.map((s) => (o.base[String(s)] ? seedS(o.base[String(s)], o) : NaN));
  const rows = scored.map((c) => {
    const ss = seeds.map((s) => c.per_seed[String(s)]).filter((x): x is SeedScore => !!x);
    const per = seeds.map((s) => (c.per_seed[String(s)] ? seedS(c.per_seed[String(s)], o) : NaN));
    const unq = new Set<string>();
    let code = false;
    for (const s of ss) for (const x of s.cards) if (isRelevant(x, o)) { if (x.score === null) unq.add(x.id); if (x.code) code = true; }
    const ex = ss.map((s) => s.exposure).filter((x): x is number => typeof x === 'number');
    const pairs = seeds.map((_, i) => i).filter((i) => Number.isFinite(per[i]) && Number.isFinite(baseS[i]));
    return {
      id: c.id, index: c.index, per,
      S: per.reduce((a, x) => a + x, 0) / per.length,
      U: unq.size, code_failure: code,
      exposure: ex.length ? ex.reduce((a, x) => a + x, 0) / ex.length : null,
      vs_base: paired(pairs.map((i) => per[i]), pairs.map((i) => baseS[i])),
    };
  });
  const sens = EXPOSURE_SENSITIVE.includes(o.tag);
  rows.sort((a, b) => Number(a.code_failure) - Number(b.code_failure)
    || Math.round(a.S / 60) - Math.round(b.S / 60)
    || a.U - b.U
    || (sens ? r2(a.exposure ?? 0) - r2(b.exposure ?? 0) : 0)
    || a.index - b.index);
  const out: Ranked[] = rows.map((r, i) => ({ id: r.id, index: r.index, rank: i + 1, S: r.S, U: r.U, code_failure: r.code_failure, exposure: r.exposure, vs_base: r.vs_base }));
  if (rows.length > 1) {
    const p = paired(rows[0].per, rows[1].per);
    out[0].vs_next = { ...p, within_noise: Number.isFinite(p.ci) && Math.abs(p.mean) <= p.ci };
  }
  return out;
}
