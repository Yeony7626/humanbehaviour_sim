import { configHash, hashOf, resolveConfig, type Plan, type RunRecord } from '@behavior-sim/sim-core';
import type { RunSession } from '../session';
import type { SeedSet } from '../design/seedSet';
import type { DesignModel } from '../design/model';
import type { StudyComparisons } from '../diagnosis/studyComparison';
import { studyRunLabel } from '../diagnosis/studyComparison';
import { compareDiagnoses, type VariantComparison } from '../diagnosis/variantCards';
import type { WhatIfCtl } from '../../whatif/run';
import { weakestPairing, type PairingLevel } from '../../whatif/pairing';
import { matchesRunConfigHash } from './evidenceContext';

export const MODEL_LIMIT = 'Model limit. These are simulated consequences under the stated programme, population and grid assumptions, not calibrated real-world wait times or proof of building performance. Gridlock escapes and the walk grid can affect stop time. Geometry checks do not establish code compliance. Review imported boundaries, access, furniture and estimated capacity before relying on a comparison.';

export interface ReviewOption {
  id: string; name: string; plan: Plan; set: SeedSet | null; status: string;
  completed: boolean; merged: Record<string, string>; pairing: PairingLevel | null;
}
export interface ReviewContext {
  session: RunSession; baseSet: SeedSet | null; comparisons: StudyComparisons | null; whatIf: WhatIfCtl | null;
}

export function matchesSession(set: SeedSet | null, session: RunSession): boolean {
  return !!set?.plan && hashOf(set.plan) === hashOf(session.plan)
    && configHash(resolveConfig(set.config)) === configHash(session.resolved)
    && set.seeds[0] === session.resolved.run.seed;
}

/** Evidence is accepted only for the displayed plan and configuration, never a previous edit. */
export function reviewModel(set: SeedSet | null, plan: Plan): DesignModel | null {
  const model = set?.shown()?.model;
  if (!set || !model || hashOf(model.plan) !== hashOf(plan) || configHash(model.config) !== configHash(resolveConfig(set.config))) return null;
  const planHash = hashOf(plan);
  if (model.n > 0 && (model.records.length !== model.n || model.records.some(r => r.plan.hash !== planHash || !matchesRunConfigHash(r.config.hash, model.config) || !set.seeds.includes(r.seed))
    || new Set(model.records.map(r => r.seed)).size !== model.n || new Set(model.records.map(r => r.build_hash)).size !== 1)) return null;
  return model;
}

export function reviewOptions({ session, baseSet, comparisons, whatIf }: ReviewContext): ReviewOption[] {
  const out: ReviewOption[] = [];
  if (comparisons && comparisons.base === baseSet && matchesSession(baseSet, session)) {
    for (const r of comparisons.runs.values()) {
      if (hashOf(r.plan) !== r.key) continue;
      out.push({ id: `study:${r.key}`, name: r.name, plan: r.plan, set: r.set,
        status: studyRunLabel(r), completed: !r.cancelled && r.set.state.phase === 'done', merged: r.merged, pairing: r.pairing });
    }
  }
  if (whatIf?.variant.edits.length && hashOf(whatIf.base) === hashOf(session.plan)
    && configHash(resolveConfig(whatIf.config)) === configHash(session.resolved) && whatIf.ev.applied) {
    const plan = whatIf.ev.applied, key = hashOf(plan), run = whatIf.tier2Run();
    if (!out.some(o => hashOf(o.plan) === key)) {
      const exact = run && hashOf(run.plan) === key ? run : null;
      const merged: Record<string, string> = {};
      for (const edit of exact?.edits ?? []) if (edit.op === 'merge' && edit.kind === 'room' && edit.ids) merged[edit.ids[1]] = edit.ids[0];
      out.push({ id: `draft:${key}`, name: whatIf.variant.name || 'Current design option', plan: exact?.plan ?? plan, set: exact?.set ?? null,
        status: exact ? exact.set.isCancelled ? `Stopped · ${exact.set.stageK} of ${exact.seeds.length} days analysed` : exact.set.state.phase === 'done' ? `${exact.set.stageK} simulated days · comparison complete` : `${exact.set.state.finished} of ${exact.seeds.length} days finished · ${exact.set.state.phase}` : 'Plan only · comparison not run',
        completed: !!exact && !exact.set.isCancelled && exact.set.state.phase === 'done', merged, pairing: exact ? weakestPairing([...exact.pairing.values()]) : null });
    }
  }
  return out;
}

/** A report opens on the explicit kept choice, never the first browsed or untested draft. */
export function retainedReviewOption(context: ReviewContext, options = reviewOptions(context)): ReviewOption | null {
  const { comparisons, baseSet, session } = context;
  if (!comparisons || comparisons.base !== baseSet || !matchesSession(baseSet, session)) return null;
  const kept = comparisons.retained;
  const key = kept?.kind === 'study' ? kept.key : kept?.comparedKey;
  const run = key ? comparisons.runs.get(key) : undefined;
  if (!run || !comparisons.canKeep(run)) return null;
  return options.find(o => o.id === `study:${key}`) ?? null;
}

export function retainedReviewLabel(context: ReviewContext): string {
  const { comparisons, baseSet, session } = context;
  if (!comparisons || comparisons.base !== baseSet || !matchesSession(baseSet, session) || !comparisons.retained) return 'No decision kept yet. Original plan shown for review.';
  const kept = comparisons.retained;
  const rooms = kept.roomIds?.map(id => session.plan.rooms.find(r => r.id === id)?.label ?? id) ?? [];
  const scope = rooms.length ? ` Area: ${rooms.join(', ')}.` : '';
  return kept.kind === 'base' ? `Decision: keep original.${scope}${retainedReviewOption(context) ? ' The tested alternative is preserved as evidence, not the chosen design.' : ''}` : retainedReviewOption(context)
    ? `Decision: keep ${kept.name}.${scope}` : `Kept option unavailable for this evidence. Original plan shown; decision requires review.${scope}`;
}

export function reviewComparison(base: DesignModel | null, option: ReviewOption | null): VariantComparison | null {
  const proposed = option?.completed ? reviewModel(option.set, option.plan) : null;
  if (!base?.n || !proposed?.n || !option) return null;
  if (configHash(base.config) !== configHash(proposed.config)) return null;
  const records = new Map(base.records.map(r => [r.seed, r]));
  if (proposed.records.some(r => records.get(r.seed)?.build_hash !== r.build_hash)) return null;
  return compareDiagnoses({ model: base, name: 'Existing arrangement' }, { model: proposed, name: option.name }, option.merged);
}

export function drawingFacts(plan: Plan) {
  return { rooms: plan.rooms.length, area: plan.rooms.reduce((n, r) => n + r.area_m2, 0),
    desks: plan.targets.filter(t => t.type === 'desk').length, seats: plan.targets.filter(t => t.type === 'seat').length,
    capacity: plan.rooms.reduce((n, r) => n + r.capacity, 0), obstacles: plan.obstacles.length };
}

export function recordLines(records: readonly RunRecord[]): string[] {
  return records.map(r => `Seed ${r.seed} · plan ${r.plan.hash} · config ${r.config.hash} · build ${r.build_hash} · run ${r.run_id}`);
}

/** Keep repeated event warnings readable without discarding their frequency or raw detail. */
export function reviewWarnings(warnings: readonly string[]) {
  const groups = new Map<string, { code: string; count: number; example: string; details: string[] }>();
  for (const warning of warnings) {
    const code = warning.match(/^W_[A-Z0-9_]+/)?.[0] ?? warning;
    const group = groups.get(code) ?? { code, count: 0, example: warning, details: [] };
    group.count++; group.details.push(warning); groups.set(code, group);
  }
  return [...groups.values()];
}
