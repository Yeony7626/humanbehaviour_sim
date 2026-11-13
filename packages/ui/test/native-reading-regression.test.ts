import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadPlan, type Plan } from '@behavior-sim/sim-core';
import { readingDrawList, readingHeader, readingReportOf } from '../src/import/native/readingReport';
import { readNativeDraft, prepareNativeReview } from '../src/import/native/review';
import { validateStatus } from '../src/import/native/client';
import { registerContext } from '../src/view/residentialContext';
import { contextOpenToBelow, openToBelow, registerUpperVolumes } from '../src/view/contextRegistry';
import { nativeStatus } from './native-fixture';

const fixture = JSON.parse(readFileSync(new URL('../../../fixtures/whole-building/native-3d.json', import.meta.url), 'utf8'));
const draftOf = () => readNativeDraft(structuredClone(fixture.meta.draft_3d), fixture.meta.expected.selection);
const opened = () => prepareNativeReview(draftOf(), 'regression').opened!;

describe('native reading compatibility and evidence', () => {
  it('keeps a 3D office stair chain even when its optional inventory report is absent', () => {
    const draft = readNativeDraft(structuredClone(fixture.meta.draft_3d_s1_l2_door), fixture.meta.expected.selection);
    const withReport = prepareNativeReview(draft, 'with report');
    delete (draft.native_source as any).readingReport;
    const withoutReport = prepareNativeReview(draft, 'without report');
    expect(withReport.issues).toEqual([]);
    expect(withoutReport.issues).toEqual([]);
    expect(withoutReport.opened!.plan.vertical_links).toEqual(withReport.opened!.plan.vertical_links);
  });
  it('refreshes explicit true/false flags and returns to the legacy rule when the flag is absent', () => {
    const source = opened().rawPlan as any;
    const plan = loadPlan(source) as Plan;
    const room = source.rooms.find((r: any) => r.id === fixture.meta.ui.not_open_to_below);
    registerUpperVolumes(source);
    expect(openToBelow(plan).has(room.id)).toBe(false);
    room.sourceUse.openToBelow = true;
    registerUpperVolumes(source);
    expect(openToBelow(plan).has(room.id)).toBe(true);
    delete room.sourceUse.openToBelow;
    registerUpperVolumes(source);
    expect(openToBelow(plan).has(room.id)).toBe(true);
    registerUpperVolumes({ id: source.id, rooms: [] });
    expect(openToBelow(plan).size).toBe(0);
  });

  it('preserves slab evidence when residential rooms become drawing-only context', () => {
    const draft = draftOf();
    const initial = prepareNativeReview(draft, 'context').opened!.rawPlan as any;
    const contextRoom = initial.native_source.residential_context.rooms.find((r: any) => r.id.includes('@'));
    expect(contextRoom).toBeDefined();
    const room = draft.rooms.find(r => r.id === contextRoom.id)!;
    room.sourceUse = { kind: 'upper-unit-volume', label: 'Upper room', evidence: 'Source slab', openToBelow: false };
    const result = prepareNativeReview(draft, 'context').opened!;
    const raw = result.rawPlan as any;
    expect(raw.native_source.residential_context.rooms.find((r: any) => r.id === room.id).openToBelow).toBe(false);
    registerContext(raw);
    expect(contextOpenToBelow(result.plan).has(room.id)).toBe(false);
    room.sourceUse.openToBelow = true;
    const changed = prepareNativeReview(draft, 'context').opened!;
    registerContext(changed.rawPlan);
    expect(contextOpenToBelow(changed.plan).has(room.id)).toBe(true);
  });

  it('keeps the capture inventory and source draft immutable', () => {
    const draft = draftOf(), before = JSON.stringify(draft);
    const report = readingReportOf(draft);
    expect(report).toEqual((draft.native_source as any).readingReport);
    report.rows[0].reason = 'local edit';
    report.counts[Object.keys(report.counts)[0]].used = 0;
    readingDrawList(draft, draft.levels[0].id);
    expect(JSON.stringify(draft)).toBe(before);
  });

  it('reports older captures honestly, including diagnosed omissions, without adding carrier fields', () => {
    const draft = draftOf(); delete (draft.native_source as any).readingReport;
    const before = JSON.stringify(draft);
    const report = readingReportOf(draft, [{ severity: 'warning', code: 'NOT_CAPTURED', message: 'No geometry supplied.', objectIds: ['missing-source', draft.rooms[0].id] }]);
    expect(report.rows.filter(r => r.nativeId === draft.rooms[0].id)).toHaveLength(1);
    expect(report.rows.find(r => r.nativeId === 'missing-source')).toMatchObject({ level: null, dropped: 'NOT_CAPTURED', reason: 'No geometry supplied.' });
    expect(readingHeader(draft, { captureVersion: 7 })).toContain('no room heights or floors above grade');
    expect(readingHeader(draft, { captureVersion: 8 })).toContain('W14.1 fields missing');
    expect(readingHeader(draft)).toBe('Read by levels: capture version unknown');
    expect(JSON.stringify(draft)).toBe(before);
  });

  it('does not invent coordinates or borrow the same source id from a different floor', () => {
    const draft = draftOf(), source = draft.native_source as any;
    const row = source.readingReport.rows.find((r: any) => r.dropped && r.level);
    source.furnishingLocations = [{ id: row.nativeId, levelId: 'different-floor', point: [123, 456] }];
    expect(readingDrawList(draft, row.level).find(r => r.nativeId === row.nativeId)?.point).toBeUndefined();
    source.furnishingLocations[0].levelId = row.level;
    expect(readingDrawList(draft, row.level).find(r => r.nativeId === row.nativeId)?.point).toEqual([123, 456]);
    expect(readingDrawList(draft, 'different-floor')).toEqual([]);
    expect(readingDrawList(draft, row.level).every(r => !!r.dropped)).toBe(true);
  });

  it('matches the captured native floor and phase to its assembled report level', () => {
    const draft = draftOf(), source = draft.native_source as any;
    const row = source.readingReport.rows.find((r: any) => r.nativeId === 'planter-1');
    expect(readingDrawList(draft, row.level).find(r => r.nativeId === row.nativeId)?.point).toEqual([8, 22]);
    source.furnishingLocations.find((item: any) => item.id === row.nativeId).phaseId = 'different-phase';
    expect(readingDrawList(draft, row.level).find(r => r.nativeId === row.nativeId)?.point).toBeUndefined();
  });

  it('falls back rather than claiming 3D for a malformed optional report', () => {
    const draft = draftOf();
    (draft.native_source as any).readingReport.rows[0].dropped = 'contradictory';
    expect(readingReportOf(draft).mode).toBe('levels');
    expect(readingHeader(draft, { captureVersion: 8 })).toContain('W14.1 fields missing');
  });

  it('accepts an optional capture version only from connector status', () => {
    expect(validateStatus(nativeStatus())).not.toHaveProperty('captureVersion');
    expect(validateStatus({ ...nativeStatus(), captureVersion: 7 }).captureVersion).toBe(7);
    for (const captureVersion of [-1, 7.5, '8', null]) expect(() => validateStatus({ ...nativeStatus(), captureVersion })).toThrow();
  });
});
