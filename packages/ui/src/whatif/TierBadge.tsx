// Tier badge of a what-if change (spec §11.2 "UI contract"; owner 2026-10-20, elements): tier 0 "same as base",
// 1 "sight only — instant re-gaze", 2 "re-run needed"; tier 3 shows its sim_tier's text and adds "use not simulated yet"
// (Layer 1). The reasons (which element, which field) are listed under it.
import { TIER_TEXT, type VariantClass } from '@behavior-sim/sim-core';

/** The badge's plain text (also used in toasts and PNG footers). */
export function tierText(cls: Pick<VariantClass, 'tier' | 'sim_tier'>): string {
  const base = TIER_TEXT[cls.sim_tier];
  return cls.tier === 3 ? `${base} · ${TIER_TEXT[3]} (seating behaviour comes later)` : base;
}

export function TierBadge({ cls, reasons = false }: { cls: Pick<VariantClass, 'tier' | 'sim_tier' | 'reasons'>; reasons?: boolean }) {
  const kind = cls.sim_tier === 0 ? 'same' : cls.sim_tier === 1 ? 'sight' : 'rerun';
  return (
    <span className="tierbadge-wrap">
      <span className={`tierbadge tier-${kind}`} data-tier={cls.tier} data-sim-tier={cls.sim_tier}
        title={cls.sim_tier === 1 ? 'The walks are unchanged: gaze is recomputed on the recorded walks, exact, no seed noise.' : cls.sim_tier === 2 ? 'The change moves people (walk grid, routes or perches): the plan must be simulated again.' : 'The applied plan equals the base.'}>
        {TIER_TEXT[cls.sim_tier]}
      </span>
      {cls.tier === 3 && <span className="tierbadge tier-use" title="Seat, counter and gathering uses are stored and shown; how they attract and hold people comes in a later version.">{TIER_TEXT[3]} (seating behaviour comes later)</span>}
      {reasons && cls.reasons.length > 0 && <ul className="tierreasons">{cls.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
    </span>
  );
}
