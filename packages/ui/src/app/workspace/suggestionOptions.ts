import { hashOf, type Plan, type TrajectoryStore } from '@behavior-sim/sim-core';
import type { Move, Problem } from '../diagnosis/derive';
import { previewMove, type MovePreview } from '../diagnosis/movePreview';

export interface SuggestedChange { key: string; move: Move; preview: MovePreview & { plan: Plan }; }

/** Only edits that expand and validate on this exact base become selectable options. */
export function suggestedChanges(plan: Plan, raw: unknown, problem: Problem, store?: TrajectoryStore): SuggestedChange[] {
  const original = hashOf(plan), seen = new Set<string>();
  return problem.moves.flatMap(move => {
    if (move.action?.kind !== 'element' && move.action?.kind !== 'plan-edit') return [];
    const preview = previewMove(plan, raw, move, store);
    if (!preview.plan || !preview.variant?.edits.length) return [];
    const key = hashOf(preview.plan);
    if (key === original || seen.has(key)) return [];
    seen.add(key);
    return [{ key, move, preview: { ...preview, plan: preview.plan } }];
  });
}
