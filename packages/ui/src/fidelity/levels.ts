// Fidelity dial (spec §2.8, owner 2026-10-23): a UI run control that decides HOW MUCH is computed (seed count, suggest
// finals, robustness, gaze seeds), never how a person behaves. It is not a run-config field and is in no hash: every
// per-seed run config is exactly today's config with that seed, so a seed's log is the same at every level and the
// seeds of all three levels form one run set (Thorough reuses Standard's five, Standard reuses Draft's one).
import { DEFAULT_MAX_CANDIDATES, type PartialRunConfig } from '@behavior-sim/sim-core';
import { DEFAULT_SEEDS, seedsFrom } from '../app/design/seedSet';

export type Fidelity = 'draft' | 'standard' | 'thorough';
export const FIDELITY_LEVELS: readonly Fidelity[] = ['draft', 'standard', 'thorough'];

export interface FidelityLevel {
  /** Run-set seeds (diagnosis, A/B each side, tier-2 what-if): seedsFrom(first, seeds). */
  seeds: number;
  /** Gaze seeds (Gaze tab, A/B gaze): the first `gaze_seeds` of the seed list. */
  gaze_seeds: number;
  /** Suggest layouts: screened candidates (opts default, not a dial knob), finalists, seeds per finalist. */
  suggest: { max_candidates: number; finalists: number; final_seeds: number };
  /** Robustness job runs automatically after the last stage. */
  robustness: boolean;
}

/** §2.8 levels table. Standard = today's defaults exactly; Draft and Thorough values are A. */
export const FIDELITY: Record<Fidelity, FidelityLevel> = {
  draft: { seeds: 1, gaze_seeds: 1, suggest: { max_candidates: DEFAULT_MAX_CANDIDATES, finalists: 0, final_seeds: 0 }, robustness: false },
  standard: { seeds: DEFAULT_SEEDS, gaze_seeds: 1, suggest: { max_candidates: DEFAULT_MAX_CANDIDATES, finalists: 3, final_seeds: DEFAULT_SEEDS }, robustness: false },
  thorough: { seeds: 10, gaze_seeds: 5, suggest: { max_candidates: DEFAULT_MAX_CANDIDATES, finalists: 3, final_seeds: 10 }, robustness: true },
};

export const FIDELITY_NAME: Record<Fidelity, string> = { draft: 'Draft', standard: 'Standard', thorough: 'Thorough' };

/** The §5 stage set {1, 3, 5, 10} ∩ [1, n]. */
export const STAGE_SET: readonly number[] = [1, 3, 5, 10];
export const stagesFor = (n: number): number[] => STAGE_SET.filter((k) => k <= n);

export interface LevelRuns { level: Fidelity; seeds: number[]; stages: number[]; configs: PartialRunConfig[] }

/** Seeds, stages and per-seed run configs of a level. The input is not mutated; configs[i] = config with seed seeds[i]. */
export function levelRuns(config: PartialRunConfig, level: Fidelity = 'standard'): LevelRuns {
  const n = FIDELITY[level].seeds;
  const seeds = seedsFrom(config.run.seed, n);
  return {
    level,
    seeds,
    stages: stagesFor(n),
    configs: seeds.map((seed) => ({ ...structuredClone(config), run: { ...structuredClone(config.run), seed } })),
  };
}
