// Run-bar, tier-strip and Jobs-panel words of the fidelity dial (spec §2.8, §11.6; owner 2026-10-23). Pure.
import { fullLabel } from '../app/design/stage';
import { FIDELITY, FIDELITY_LEVELS, FIDELITY_NAME, type Fidelity } from './levels';
import { daysText, stageLabel } from './wording';

/** The level whose seed count is n, or null for a custom N (`?seeds=7`, the simulated-days box). */
export const levelOfN = (n: number): Fidelity | null => FIDELITY_LEVELS.find((l) => FIDELITY[l].seeds === n) ?? null;
/** "Standard", or "7 days (custom)". */
export const levelText = (n: number) => { const l = levelOfN(n); return l ? FIDELITY_NAME[l] : `${daysText(n)} (custom)`; };
/** Jobs-panel stage: "Standard · 3 of 5 days" (before the first stage: "Standard · 0 of 5 days"). */
export const jobStageText = (k: number, n: number) => `${levelText(n)} · ${k} of ${daysText(n)}`;

/** Tier line of stage k of an n-seed set: the Draft label below 5, "k simulated days · average, range ±" from 5, and
 *  "refining: k of n days" while later stages are still coming. */
export function stageTierText(k: number, n: number): string {
  if (k <= 0) return '';
  const head = stageLabel(k) ?? fullLabel(k);
  return k < n ? `${head} · refining: ${k} of ${daysText(n)}` : head;
}

/** Gaze seeds of a run set of n seeds (§2.8: Draft / Standard 1, the quick-look seed; Thorough the first 5). */
export const gazeSeedsFor = (n: number) => Math.min(n, FIDELITY[levelOfN(n) ?? 'standard'].gaze_seeds);
/** Gaze stage line (no verdict, §11.6): "Thorough · gaze on 3 of 5 days". */
export const gazeStageText = (done: number, n: number) => `${levelText(n)} · gaze on ${done} of ${daysText(gazeSeedsFor(n))}`;

/** Level choices in the run bar, with what each one runs (§2.8 levels table). */
export const LEVEL_HINT: Record<Fidelity, string> = {
  draft: `1 simulated day: direction only, no ± (quick screening)`,
  standard: `5 simulated days: average and range, shown at 1 → 3 → 5 days (today's default)`,
  thorough: `10 simulated days, gaze on 5 days, robustness check after the last stage: shown at 1 → 3 → 5 → 10 days`,
};
