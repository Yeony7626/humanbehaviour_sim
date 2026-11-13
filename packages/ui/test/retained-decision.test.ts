// Non-gate regressions: session choices remain tied to exact completed evidence.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { configHash, createSim, hashOf, loadPlan, resolveConfig, type Plan } from '@behavior-sim/sim-core';
import { SeedSet } from '../src/app/design/seedSet';
import type { DesignModel } from '../src/app/design/model';
import type { RunSession } from '../src/app/session';
import { StudyComparisons, type StudyRun } from '../src/app/diagnosis/studyComparison';
import { retainedReviewLabel, retainedReviewOption, reviewOptions } from '../src/app/workspace/reviewEvidence';

const raw = JSON.parse(readFileSync(new URL('../../../fixtures/layout/rooms.json', import.meta.url), 'utf8'));
const config = { run: { seed: 7, duration_s: 1 } }, resolved = resolveConfig(config);
function completed(input: unknown) {
  const plan = loadPlan(input) as Plan, set = new SeedSet(input, config, [7]);
  const sim = createSim(plan, config, { build_hash: 'retained-test' }); sim.step(sim.total_steps);
  // Only identity fields are needed here; the attached record is an actual simulation output.
  set.model = { plan, config: resolved, n: 1, records: [sim.runRecord()] } as DesignModel;
  set.plan = plan; set.state.phase = 'done'; return set;
}
function setup() {
  const base = completed(raw), altered = structuredClone(raw); altered.rooms[1].capacity += 1;
  const proposed = completed(altered), comparisons = new StudyComparisons(base);
  const run: StudyRun = { key: hashOf(proposed.plan!), name: 'Tested option', plan: proposed.plan!, set: proposed, cancelled: false, pairing: 'same headcount', merged: {}, history: new Map(), unstable: new Map() };
  comparisons.runs.set(run.key, run);
  const session = { plan: base.plan, resolved } as RunSession;
  return { base, run, comparisons, context: { session, baseSet: base, comparisons, whatIf: null } };
}

it('never defaults to an unkept option and retains exact choice independently of browsing and later candidates', () => {
  const { comparisons, run, context } = setup();
  expect(reviewOptions(context)).toHaveLength(1);
  expect(retainedReviewOption(context)).toBeNull();
  const roomIds = ['op'];
  expect(comparisons.keep(run, { findingId: 'held:op', roomIds })).toBe(true);
  roomIds.push('other-room');
  expect(comparisons.retained?.roomIds).toEqual(['op']);
  const kept = comparisons.retained;
  comparisons.get(context.session.plan); // Merely browsing another drawing has no effect.
  const later = structuredClone(run.plan); later.rooms[1].capacity += 1;
  comparisons.runs.set(hashOf(later), { ...run, key: hashOf(later), name: 'Later unkept option', plan: later });
  expect(comparisons.retained).toBe(kept);
  expect(retainedReviewOption(context)?.id).toBe(`study:${run.key}`);
  expect(retainedReviewLabel(context)).toContain('Decision: keep Tested option.');
});

it('keeps original with its tested alternative attached as evidence, not as the decision', () => {
  const { comparisons, run, context } = setup();
  comparisons.keep(run);
  comparisons.keepOriginal({ findingId: 'held:op', roomIds: ['op'] }, run);
  expect(comparisons.retained).toMatchObject({ kind: 'base', comparedKey: run.key, findingId: 'held:op' });
  expect(retainedReviewLabel(context)).toContain('Decision: keep original.');
  expect(retainedReviewLabel(context)).toContain('not the chosen design');
  expect(retainedReviewOption(context)?.id).toBe(`study:${run.key}`);
  comparisons.keepOriginal();
  expect(retainedReviewOption(context)).toBeNull();
});

it('rejects incomplete, cancelled, stale, differently seeded or differently built evidence without replacing the decision', () => {
  const { comparisons, run, context } = setup();
  comparisons.keepOriginal();
  const original = comparisons.retained;
  const validRecord = structuredClone(run.set.model!.records[0]);
  for (const change of [
    () => { run.set.state.phase = 'running'; },
    () => { run.cancelled = true; },
    () => { run.set.model!.records[0].plan.hash = 'other-plan'; },
    () => { run.set.model!.records[0].config.hash = configHash(resolveConfig({ run: { seed: 7, duration_s: 2 } })); },
    () => { run.set.model!.records[0].seed = 99; },
    () => { run.set.model!.records[0].build_hash = 'different-build'; },
  ]) {
    run.set.state.phase = 'done'; run.cancelled = false; run.set.model!.records = [structuredClone(validRecord)]; change();
    expect(comparisons.keep(run)).toBe(false);
    expect(comparisons.retained).toBe(original);
  }
  run.set.model!.records = [validRecord];
  expect(comparisons.keep(run)).toBe(true);
  run.plan.rooms[1].capacity += 1;
  expect(retainedReviewOption(context)).toBeNull();
  expect(retainedReviewLabel(context)).toContain('requires review');
});

it('does not carry a kept decision into a different base session or controller', () => {
  const { base, comparisons, run, context } = setup(); comparisons.keep(run);
  expect(retainedReviewOption({ ...context, comparisons: new StudyComparisons(base) })).toBeNull();
  expect(retainedReviewOption({ ...context, session: { ...context.session, resolved: resolveConfig({ run: { seed: 8, duration_s: 1 } }) } as RunSession })).toBeNull();
});
