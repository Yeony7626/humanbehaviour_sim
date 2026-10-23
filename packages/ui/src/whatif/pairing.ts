// Tier-2 run semantics (spec §11.2 "Run semantics"; owner 2026-10-22, tier 2): a tier-2 variant is a plan, run as a
// 1-seed quick look on the base's quick-look seed, then the run set on exactly the base run set's seed list; seed s of
// the variant pairs with seed s of the base (common random numbers, §5). The pairing level is reported on the comparison.
import { canonicalJson, type PopulationHash } from '@behavior-sim/sim-core';

export type PairingLevel = 'same people' | 'same headcount' | 're-drawn';

/** Pairing level from `populationHash` of the two sides for one seed: hashes equal → same people; else equal anchors
 *  (room ids, order and P) → same headcount; else re-drawn. */
export function pairingLevel(base: Pick<PopulationHash, 'hash' | 'anchors'>, variant: Pick<PopulationHash, 'hash' | 'anchors'>): PairingLevel {
  if (base.hash === variant.hash) return 'same people';
  return canonicalJson(base.anchors) === canonicalJson(variant.anchors) ? 'same headcount' : 're-drawn';
}

/** What the pairing level means, in the comparison's words. */
export const PAIRING_TEXT: Record<PairingLevel, string> = {
  'same people': 'every person arrives, sits and leaves as in the base; only the plan differs',
  'same headcount': 'the same number of people come and go at the same times, but desks and later draws (visitors, staff) differ',
  're-drawn': 'the headcount changed, so the people are drawn again; seeds still pair, but the noise is not reduced',
};

/** The weakest pairing level over seeds (re-drawn < same headcount < same people). */
export function weakestPairing(levels: readonly PairingLevel[]): PairingLevel | null {
  if (!levels.length) return null;
  return levels.includes('re-drawn') ? 're-drawn' : levels.includes('same headcount') ? 'same headcount' : 'same people';
}

/** The variant's quick-look seed and run-set seed list: those of the base run set. */
export function tier2RunPlan(base: { seeds: readonly number[]; quick_seed: number }): { quick_seed: number; seeds: number[] } {
  return { quick_seed: base.quick_seed, seeds: [...base.seeds] };
}
