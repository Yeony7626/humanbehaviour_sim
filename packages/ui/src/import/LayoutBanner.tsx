// "Layout not drawn" banner and confidence flag (owner decision 2026-10-22, decisions.md row "plans without furniture",
// reading (a), steps 1 / 2; UI only: nothing is added to the plan, so no hash changes). A plan with no furniture or other
// elements (`obstacles[]` empty) walks and looks across open floor, and its desks and seats come from the auto-target rule
// where the file states none: answers that depend on the fit-out (sight, crowding at desks, queue room) are flagged.
import type { Plan } from '@behavior-sim/sim-core';

/** True when the plan draws no furniture or element at all (A: the empty `obstacles[]` is the test). */
export const layoutNotDrawn = (p: Pick<Plan, 'obstacles'>) => p.obstacles.length === 0;

export function LayoutBanner({ plan }: { plan: Plan }) {
  if (!layoutNotDrawn(plan)) return null;
  const auto = plan.targets.filter((t) => t.auto_generated).length;
  return (
    <div className="layoutbanner" role="note" data-testid="layout-not-drawn">
      <span className="chip warn" title="Confidence flag: results that depend on the fit-out are low confidence on this plan">layout not drawn · low confidence</span>
      {' '}This plan draws no furniture or elements, so people walk and look across open floor{auto ? ` and ${auto} desk / seat point${auto > 1 ? 's were' : ' was'} placed by the default lattice` : ''}. Sight, crowding at desks and queue room are low confidence until the layout is drawn.
    </div>
  );
}
