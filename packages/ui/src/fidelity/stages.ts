// Stage assembler (spec §5 stage rule, owner 2026-10-23): stage k is defined by seed identity, never by completion
// order. With the seed list S, stage k is published when all of S[0..k−1] are done, and its numbers are the existing
// `aggregate` over exactly those k records in seed-list order, so stage k equals a direct k-seed run set value for
// value. One arrival can publish several stages (the last missing seed of 1..5 publishes 3 and 5 together).
import type { RunRecord } from '@behavior-sim/sim-core';
import { aggregate, type RunSetSummary } from '../runset/aggregate';
import { stagesFor } from './levels';

export interface Stage { k: number; seeds: number[]; records: RunRecord[]; summary: RunSetSummary }

/** Generic form: publishes stage ks as their seed prefixes complete (for views whose per-seed item is not a RunRecord). */
export function createStageTracker(seeds: readonly number[]) {
  const list = [...seeds], stages = stagesFor(list.length), got = new Set<number>(), done = new Set<number>();
  return {
    stages,
    /** Marks a seed done; returns the stage ks this arrival publishes, ascending. */
    add(seed: number): number[] {
      got.add(seed);
      const out: number[] = [];
      for (const k of stages) {
        if (done.has(k)) continue;
        if (list.slice(0, k).every((s) => got.has(s))) { done.add(k); out.push(k); }
      }
      return out;
    },
    /** The highest published stage, 0 if none. */
    get reached(): number { return Math.max(0, ...done); },
  };
}

export function createStageAssembler(seeds: readonly number[]) {
  const list = [...seeds], tracker = createStageTracker(list), got = new Map<number, RunRecord>();
  return {
    stages: tracker.stages,
    add(record: RunRecord): Stage[] {
      got.set(record.seed, record);
      return tracker.add(record.seed).map((k) => {
        const s = list.slice(0, k), records = s.map((x) => got.get(x)!);
        return { k, seeds: s, records, summary: aggregate(records) };
      });
    },
  };
}
