import { describe, expect, it } from 'vitest';
import { configHash, resolveConfig } from '@behavior-sim/sim-core';
import { readAppliedSettings, sameAppliedSettings, writeAppliedSettings, workspaceConfig } from '../src/app/workspace/settings';

describe('workspace run settings', () => {
  it('applies an explicit step-free share through complete profiles and preserves all other inputs', () => {
    const source = { run: { seed: 7 }, parameters: { vertical: { stair_share: { impaired_always_lift: false } } } };
    const original = resolveConfig(source);
    expect(workspaceConfig(source, {})).toBe(source);
    const applied = resolveConfig(workspaceConfig(source, { stepFree: .25 }));
    expect(applied.profiles).toEqual(original.profiles.map(profile => ({ ...profile, mobility: { ...profile.mobility, impaired_share: .25 } })));
    expect(applied.parameters.vertical.stair_share).toEqual({ ...original.parameters.vertical.stair_share, impaired_always_lift: true });
    expect(configHash(applied)).not.toBe(configHash(original));
    expect(configHash(resolveConfig(workspaceConfig(source, {})))).toBe(configHash(original));
    expect(original.parameters.vertical.stair_share.impaired_always_lift).toBe(false);
    const scripted = { ...source, population: { actors: [{ arrive_s: 0, agenda: [], always_lift: false }] } };
    expect(workspaceConfig(scripted, { stepFree: 1 })).toEqual(scripted);
    for (const stepFree of [NaN, -1, 1.1]) expect(() => workspaceConfig(source, { stepFree })).toThrow();
  });
  it('restores only an applied step-free share and clears it with source settings', () => {
    const query = new URLSearchParams();
    const applied = { draft: { stepFree: .2 }, days: 1, deskPolicy: 'assigned' as const, stress: null };
    writeAppliedSettings(query, applied);
    expect(readAppliedSettings(query)).toEqual(applied);
    expect(sameAppliedSettings(applied, { ...applied, draft: { stepFree: .3 } })).toBe(false);
    for (const value of ['', 'NaN', '-1', '2']) expect(readAppliedSettings(new URLSearchParams(`stepfree=${value}`)).draft).toEqual({});
    writeAppliedSettings(query, { ...applied, draft: {} });
    expect(query.has('stepfree')).toBe(false);
  });
  it('preserves source settings until the owner changes a value', () => {
    const source = { scenario: { occupancy_fraction: .6, weekday: 'fri' as const, day_type: 'weekday' as const, window: { start_s: 30000, end_s: 36000 } }, run: { seed: 7 } };
    expect(workspaceConfig(source, {})).toEqual(source);
    const next = workspaceConfig(source, { occupancy: .75, weekday: 'mon' });
    expect(next.scenario).toEqual({ ...source.scenario, occupancy_fraction: .75, weekday: 'mon' });
    expect(next.run).toEqual(source.run);
    expect(source.scenario.occupancy_fraction).toBe(.6);
  });
  it('rejects invalid attendance instead of sending it to the simulation', () => {
    expect(() => workspaceConfig({ run: { seed: 1 } }, { occupancy: NaN })).toThrow();
    expect(() => workspaceConfig({ run: { seed: 1 } }, { occupancy: 1.1 })).toThrow();
  });
  it('reloads the applied Friday half-attendance scenario without carrying later draft edits', () => {
    const query = new URLSearchParams('scene=arch540-a&panel=change&workspace=report');
    const applied = { draft: { weekday: 'fri' as const, occupancy: .5 }, days: 2, deskPolicy: 'hot-desk' as const, stress: 'busy-day' };
    writeAppliedSettings(query, applied);
    const draft = { ...applied.draft, occupancy: .25 };
    const reloaded = readAppliedSettings(new URLSearchParams(query.toString()));
    expect(reloaded).toEqual(applied);
    expect(reloaded.draft.occupancy).not.toBe(draft.occupancy);
    expect(query.get('workspace')).toBe('report');
    expect(sameAppliedSettings(reloaded, applied)).toBe(true);
    expect(sameAppliedSettings(reloaded, { ...applied, draft })).toBe(false);
  });
  it('does not interpret missing, blank or invalid query values as attendance overrides', () => {
    for (const value of ['', 'attendance=', 'attendance=NaN', 'attendance=2&weekday=sunday&seeds=99&desks=other&stress=unknown']) {
      expect(readAppliedSettings(new URLSearchParams(value))).toEqual({ draft: {}, days: 5, deskPolicy: 'assigned', stress: null });
    }
    expect(readAppliedSettings(new URLSearchParams('attendance=0&seeds=1&weekday=mon')).draft).toEqual({ occupancy: 0, weekday: 'mon' });
  });
  it('clears obsolete applied overrides when returning to source defaults', () => {
    const query = new URLSearchParams('attendance=.5&weekday=fri&stress=busy-day');
    const defaults = { draft: {}, days: 1, deskPolicy: 'assigned' as const, stress: null };
    writeAppliedSettings(query, defaults);
    expect(readAppliedSettings(query)).toEqual(defaults);
    expect(query.has('attendance')).toBe(false);
    expect(query.has('weekday')).toBe(false);
    expect(query.has('stress')).toBe(false);
  });
});
