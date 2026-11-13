// Non-gate regressions: completed real runs survive a reload, never a mismatched cache entry.
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createSim, hashOf, loadPlan, resolveConfig, type Plan } from '@behavior-sim/sim-core';
import { SeedSet } from '../src/app/design/seedSet';
import { computeDesign } from '../src/app/design/designWorker';
import { buildModel } from '../src/app/design/model';
import { aggregate } from '../src/runset/aggregate';
import * as cache from '../src/runset/cache';
import { StudyComparisons, type StudyRun } from '../src/app/diagnosis/studyComparison';
import { cacheSnapshot, matchingSavedSet, type SavedDecision } from '../src/app/diagnosis/studyRetention';

const raw = JSON.parse(readFileSync(new URL('../../../fixtures/layout/rooms.json', import.meta.url), 'utf8'));
const config = { run: { seed: 7, duration_s: 1 } }, env = { build_hash: 'retention-real-run' };
let baseFixture: SeedSet, optionFixture: SeedSet;
let values: Map<string, string>, cached: Map<string, cache.CachedSet>;
const controllers: StudyComparisons[] = [];

function completed(input: unknown, seeds = [7]): SeedSet {
  const set = new SeedSet(input, config, seeds, env), plan = loadPlan(input) as Plan;
  const runs = seeds.map(seed => {
    const sim = createSim(plan, { ...config, run: { ...config.run, seed } }, env); sim.step(sim.total_steps);
    return { record: sim.runRecord(), events: [...sim.events] };
  });
  const d = computeDesign(input, config, runs);
  const model = buildModel(plan, resolveConfig(config), d.static, d.runs, runs.map(r => r.record));
  set.restore({ model, findings: [], summary: aggregate(model.records), flow: null, duration: 1 });
  for (const k of set.stageKs) {
    const records = model.records.slice(0, k);
    const stageModel = buildModel(plan, resolveConfig(config), d.static, d.runs.slice(0, k), records);
    set.stageResults.set(k, { k, model: stageModel, findings: [], summary: aggregate(records) });
  }
  return set;
}
function fresh(fixture = baseFixture) {
  const set = new SeedSet(fixture.rawPlan, fixture.config, [...fixture.seeds], env);
  set.restore(structuredClone(cacheSnapshot(fixture, 'fixture')!));
  return set;
}
function controller(base = fresh(), environment = env) {
  const ctl = new StudyComparisons(base, environment); controllers.push(ctl); return ctl;
}
function setup() {
  const ctl = controller(), set = fresh(optionFixture);
  set.stageResults = structuredClone(optionFixture.stageResults);
  const run: StudyRun = { key: hashOf(set.plan!), name: 'Tested room capacity', plan: set.plan!, set, cancelled: false,
    pairing: 'same headcount', merged: {}, history: new Map(), unstable: new Map() };
  ctl.runs.set(run.key, run); return { ctl, run };
}
const settled = async (ctl: StudyComparisons) => vi.waitFor(() => expect(['loading', 'saving']).not.toContain(ctl.persistenceStatus));

beforeAll(() => {
  baseFixture = completed(raw);
  const changed = structuredClone(raw); changed.rooms[1].capacity += 1;
  optionFixture = completed(changed);
});
beforeEach(() => {
  values = new Map(); cached = new Map();
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); } });
  vi.spyOn(cache, 'saveCached').mockImplementation(async value => { cached.set(value.key, structuredClone(value)); return true; });
  vi.spyOn(cache, 'loadCached').mockImplementation(async key => structuredClone(cached.get(key) ?? null));
});
afterEach(() => { for (const ctl of controllers.splice(0)) ctl.dispose(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('restores an explicit tested option and exact evidence without starting a simulation', async () => {
  const { ctl, run } = setup();
  expect(ctl.keep(run, { findingId: 'held:op', roomIds: ['op'] })).toBe(true);
  expect(ctl.persistenceStatus).toBe('saving');
  await settled(ctl); expect(ctl.persistenceStatus).toBe('saved');
  const execute = vi.spyOn(SeedSet.prototype, 'run');
  const restored = controller();
  expect(restored.restoreReady).toBe(false);
  await settled(restored);
  expect(restored.persistenceStatus).toBe('saved');
  expect(restored.retained).toEqual(ctl.retained);
  expect(restored.retainedRun?.set.restored).toBe(true);
  expect(restored.retainedRun?.set.model?.records).toEqual(run.set.model?.records);
  expect(restored.retainedRun?.set.model?.metrics).toEqual(run.set.model?.metrics);
  expect([...restored.retainedRun!.set.stageResults.keys()]).toEqual([1]);
  expect(execute).not.toHaveBeenCalled();
  expect([...cached.keys()].filter(k => k.startsWith('review-option:'))).toHaveLength(1);
});

it('restores keeping original together with the tested alternative and scoped region', async () => {
  const { ctl, run } = setup();
  ctl.keepOriginal({ findingId: 'held:op', roomIds: ['op'] }, run); await settled(ctl);
  const restored = controller(); await settled(restored);
  expect(restored.retained).toEqual({ kind: 'base', comparedKey: run.key, findingId: 'held:op', roomIds: ['op'] });
  expect(restored.canKeep(restored.runs.get(run.key)!)).toBe(true);
});

it('does not inherit a choice after plan, configuration, seeds or build change', async () => {
  const { ctl, run } = setup(); ctl.keep(run); await settled(ctl);
  const changedConfig = new SeedSet(raw, { run: { seed: 7, duration_s: 2 } }, [7], env);
  const changedSeeds = new SeedSet(raw, config, [7, 8], env);
  for (const next of [controller(fresh(optionFixture)), controller(changedConfig), controller(changedSeeds), controller(fresh(), { build_hash: 'new-build' })]) {
    expect(next.storageKey).not.toBe(ctl.storageKey);
    expect(next.retained).toBeNull(); expect(next.persistenceStatus).toBe('idle');
  }
});

it('rejects corrupt metadata, missing evidence and independently mismatched record identities', async () => {
  const { ctl, run } = setup(); ctl.keep(run); await settled(ctl);
  const text = values.get(ctl.storageKey!)!, meta = JSON.parse(text) as SavedDecision;
  const good = structuredClone(cached.get(meta.option!.cache)!);
  for (const mutation of [
    () => { values.set(ctl.storageKey!, '{broken'); },
    () => { cached.delete(meta.option!.cache); },
    () => { cached.get(meta.option!.cache)!.model.records[0].seed = 99; },
    () => { cached.get(meta.option!.cache)!.model.records[0].build_hash = 'stale-build'; },
    () => { cached.get(meta.option!.cache)!.model.records[0].plan.hash = 'stale-plan'; },
    () => { cached.get(meta.option!.cache)!.model.records[0].config.hash = 'stale-config'; },
  ]) {
    values.set(ctl.storageKey!, text); cached.set(meta.option!.cache, structuredClone(good)); mutation();
    const restored = controller(); await settled(restored);
    expect(restored.retained).toBeNull(); expect(restored.runs.size).toBe(0);
    expect(restored.persistenceStatus).toBe('invalid');
  }
});

it('marks interrupted saving explicitly and prevents an older async save replacing the newer decision', async () => {
  const releases: Array<() => void> = [];
  vi.mocked(cache.saveCached).mockImplementation(value => new Promise(resolve => releases.push(() => { cached.set(value.key, structuredClone(value)); resolve(true); })));
  const { ctl, run } = setup(); ctl.keep(run);
  const reloadedTooSoon = controller();
  expect(reloadedTooSoon.persistenceStatus).toBe('invalid'); expect(reloadedTooSoon.retained).toBeNull();
  ctl.keepOriginal({ roomIds: ['op'] }, run);
  releases[2](); releases[3](); await settled(ctl);
  expect(JSON.parse(values.get(ctl.storageKey!)!).decision.kind).toBe('base');
  releases[0](); releases[1](); await Promise.resolve(); await Promise.resolve();
  expect(JSON.parse(values.get(ctl.storageKey!)!).decision.kind).toBe('base');
  const restored = controller(); await settled(restored);
  expect(restored.retained?.kind).toBe('base');
});

it('keeps the current choice usable when storage is unavailable and never claims it was saved', async () => {
  const { ctl, run } = setup();
  vi.mocked(cache.saveCached).mockResolvedValue(false);
  expect(ctl.keep(run)).toBe(true); await settled(ctl);
  expect(ctl.retained?.kind).toBe('study'); expect(ctl.persistenceStatus).toBe('unavailable');
  expect(ctl.persistenceMessage).toContain('download');
  vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('quota'); } });
  ctl.keepOriginal(); expect(ctl.persistenceStatus).toBe('unavailable');
});

it('validates completed baseline identity and waits for its matching result before exposing restoration', async () => {
  const { ctl, run } = setup(); ctl.keep(run); await settled(ctl);
  const waitingBase = new SeedSet(raw, config, [7], env), restored = controller(waitingBase);
  await Promise.resolve(); await Promise.resolve();
  expect(restored.restoreReady).toBe(false); expect(restored.retained).toBeNull();
  waitingBase.restore(cacheSnapshot(baseFixture, 'fixture')!);
  await settled(restored); expect(restored.retained?.kind).toBe('study');
  const key = cache.cacheKey(raw, config, [7], env.build_hash), snapshot = cacheSnapshot(baseFixture, key)!;
  expect(matchingSavedSet(snapshot, baseFixture, env.build_hash, key)).toBe(true);
  snapshot.summary = { ...snapshot.summary, seeds: [99] };
  expect(matchingSavedSet(snapshot, baseFixture, env.build_hash, key)).toBe(false);
});

it('restores all five-day comparison stages after the idle baseline completes and rejects a corrupt intermediate stage', async () => {
  const seeds = [7, 8, 9, 10, 11], base = completed(raw, seeds);
  const changed = structuredClone(raw); changed.rooms[1].capacity += 1;
  const set = completed(changed, seeds), ctl = controller(base);
  const run: StudyRun = { key: hashOf(set.plan!), name: 'Five-day tested option', plan: set.plan!, set,
    cancelled: false, pairing: 'same headcount', merged: {}, history: new Map(), unstable: new Map() };
  ctl.runs.set(run.key, run); ctl.compare(run);
  expect([...run.history.keys()]).toEqual([1, 3, 5]);
  expect(ctl.keep(run)).toBe(true); await settled(ctl);
  expect(ctl.persistenceStatus).toBe('saved');

  const idleBase = new SeedSet(raw, config, seeds, env), restored = controller(idleBase);
  await Promise.resolve(); await Promise.resolve();
  expect(idleBase.state.phase).toBe('idle');
  expect(restored.persistenceStatus).toBe('loading'); expect(restored.retained).toBeNull();
  const storedBefore = values.get(ctl.storageKey!);
  restored.keepOriginal();
  expect(restored.keep(run)).toBe(false);
  expect(restored.retained).toBeNull(); expect(restored.persistenceStatus).toBe('loading');
  expect(values.get(ctl.storageKey!)).toBe(storedBefore);
  // This is the real SeedSet notification used when App's asynchronous baseline cache load finishes.
  idleBase.restore(cacheSnapshot(base, 'baseline-fixture')!);
  await settled(restored);
  expect(restored.persistenceStatus).toBe('saved');
  const recovered = restored.retainedRun!;
  expect([...recovered.set.stageResults.keys()]).toEqual([1, 3, 5]);
  for (const [k, stage] of recovered.set.stageResults) {
    expect(stage.model.n).toBe(k);
    expect(stage.model.records.map(r => r.seed)).toEqual(seeds.slice(0, k));
    expect(stage.summary?.seeds).toEqual(seeds.slice(0, k));
    expect(recovered.history.get(k)?.statuses).toEqual(run.history.get(k)?.statuses);
  }
  expect(recovered.unstable).toEqual(run.unstable);
  expect(recovered.set.model?.records).toEqual(set.model?.records);

  const meta = JSON.parse(values.get(ctl.storageKey!)!) as SavedDecision;
  const saved = cached.get(meta.option!.cache)! as import('../src/app/diagnosis/studyRetention').SavedStudy;
  const intermediate = saved.stages.find(stage => stage.k === 3)!;
  intermediate.model.records[1] = { ...intermediate.model.records[1], seed: 99 };
  expect(saved.model.records.map(r => r.seed)).toEqual(seeds);
  const corrupt = controller(fresh(base)); await settled(corrupt);
  expect(corrupt.persistenceStatus).toBe('invalid');
  expect(corrupt.retained).toBeNull(); expect(corrupt.runs.size).toBe(0);
});
