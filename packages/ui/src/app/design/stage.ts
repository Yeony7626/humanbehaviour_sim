// Result tiers of a run set (owner decision 2026-10-20: "show geometry answers instantly on plan load, and add a 1-seed
// quick-look mode with the 5-seed run continuing in the background"). One place for the tier labels, so the findings
// rail, the question panels, the Answer box, the A/B scorecard and the tests say the same words.
//   geometry — walk to core, egress, amenity walks: from the plan's routes, no simulation; behaviour rows wait.
//   quick    — one simulated day (the first seed of the set): every panel filled, no ± yet, CI-based verdicts provisional.
//   full     — the N-seed set: mean ± 95 % CI; replaces the quick look in place.
export type Tier = 'none' | 'geometry' | 'quick' | 'full';

export const GEOMETRY_LABEL = 'from the plan geometry (no simulation needed)';
export const WAITING = 'waiting for simulation';
export const QUICK_LABEL = 'Quick look · 1 simulated day · no ± yet';
export const PROVISIONAL = 'provisional · 1 day, no ± yet';
/** "5 days · mean ± 95 % CI"; one day is a single seed with no CI. */
export const fullLabel = (n: number) => (n > 1 ? `${n} simulated days · average, range ±` : '1 simulated day · no range yet');
/** Toast when the N-seed set replaces the quick look. */
export const updatedToast = (n: number) => `Updated with ${n} simulated days · average and range`;

/** Label of a tier for a set of `n` seeds. */
export function tierLabel(tier: Tier, n: number): string {
  if (tier === 'geometry') return `Plan geometry · ${GEOMETRY_LABEL}`;
  if (tier === 'quick') return QUICK_LABEL;
  if (tier === 'full') return fullLabel(n);
  return '';
}

/** What the behaviour rows say while only the geometry is in: "waiting for simulation (quick look 34 %)". */
export function waitingText(quickProgress: number | null, quick: boolean): string {
  if (quickProgress === null || !Number.isFinite(quickProgress)) return WAITING;
  return `${WAITING} (${quick ? 'quick look' : 'run set'} ${Math.round(100 * Math.min(1, Math.max(0, quickProgress)))} %)`;
}
