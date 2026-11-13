// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { hashOf, loadPlan, type Plan } from '@behavior-sim/sim-core';
import type { OpenedPlan } from '../src/import/OpenPlan';
import { PlanIntakeReview } from '../src/app/workspace/PlanIntakeReview';
import { intakeDrawing, suggestPlanDetail } from '../src/app/workspace/planDetail';

vi.mock('../src/app/diagnosis/StudyCanvas', () => ({ StudyCanvas: ({ label }: { label: string }) => createElement('div', { role: 'img', 'aria-label': label }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const here = import.meta.url;
const fixture = JSON.parse(readFileSync(new URL('../../../fixtures/layout/rooms.json', here), 'utf8'));
type Raw = typeof fixture;
const bare = (): Raw => ({ ...structuredClone(fixture), targets: [], obstacles: [], service_points: [] });
const open = (raw: Raw): OpenedPlan => {
  const plan = loadPlan(structuredClone(raw));
  if (Array.isArray(plan)) throw new Error(plan.map(e => e.message).join('\n'));
  return { plan, rawPlan: raw, hash: hashOf(plan), file: 'my-floor.plan.json', warnings: [] };
};
const furnished = (): Raw => {
  const raw = bare();
  raw.targets = raw.rooms.filter((r: { tag: string }) => r.tag !== 'corridor').map((r: { id: string; level: string; polygon: number[][] }) => ({ id: `drawn-${r.id}`, level: r.level, room: r.id, type: 'desk', point: [r.polygon[0][0] + 1, r.polygon[0][1] + 1], assignment: 'shared' }));
  return raw;
};
let container: HTMLDivElement, root: Root;
beforeEach(() => { container = document.createElement('div'); document.body.append(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); });

it('suggests mid for room-and-door geometry, without mistaking normalised automatic desks for source furniture', () => {
  const opened = open(bare()), before = JSON.stringify(opened);
  expect(opened.plan.targets.length).toBeGreaterThan(0);
  const suggestion = suggestPlanDetail(opened);
  expect(suggestion.stage).toBe('mid'); expect(suggestion.topologyIncomplete).toBe(false);
  expect(suggestion.counts.drawnPlaces).toBe(0); expect(suggestion.counts.generatedPlaces).toBeGreaterThan(0);
  expect(suggestion.reasons.join(' ')).toContain('do not count as source furniture');
  expect(intakeDrawing(opened).targets).toHaveLength(0);
  expect(JSON.stringify(opened)).toBe(before);
});

it('suggests high for source desk/seat positions throughout the relevant rooms', () => {
  const suggestion = suggestPlanDetail(open(furnished()));
  expect(suggestion.stage).toBe('high'); expect(suggestion.counts.drawnPlaces).toBe(6);
  expect(suggestion.counts.mixedRooms).toBe(0);
  expect(suggestion.limitations.join(' ')).toContain('completeness');
});

it('suggests mid for mixed furniture coverage and explains the rooms still needing review', () => {
  const raw = furnished(); raw.targets = raw.targets.slice(0, 1);
  const suggestion = suggestPlanDetail(open(raw));
  expect(suggestion.stage).toBe('mid'); expect(suggestion.counts.drawnPlaces).toBe(1);
  expect(suggestion.counts.mixedRooms).toBe(5);
  expect(suggestion.reasons.join(' ')).toContain('some rooms');
});

it('excludes generated kits, materialised estimates and inferred native approaches even when present in the stated file', () => {
  const raw = furnished(); raw.targets.forEach((target: { id: string }, i: number) => { target.id = `${['lay-room-0-', 'native-estimated-', 'pdf-estimated-', 'revit-approach-', 'auto-', 'lay-room-1-'][i]}${i}`; });
  raw.obstacles = [{ id: 'lay-op-0-0', level: 'L00', category: 'furniture', name: 'Desk', polygon: [[2, 2], [3, 2], [3, 3], [2, 3]] }];
  const opened = open(raw), suggestion = suggestPlanDetail(opened);
  expect(suggestion.stage).toBe('mid'); expect(suggestion.counts.drawnPlaces).toBe(0);
  expect(suggestion.counts.furniture).toBe(0); expect(suggestion.counts.generatedFurniture).toBe(1);
  expect(intakeDrawing(opened).targets).toHaveLength(0); expect(intakeDrawing(opened).obstacles).toHaveLength(0);
});

it('does not call a wall, column or screen-only plan furnished', () => {
  const raw = bare();
  raw.obstacles = ['Wall', 'Screen', 'Column'].map((name, i) => ({ id: `structure-${i}`, level: 'L00', name, category: 'structure', polygon: [[i + 1, 1], [i + 1.5, 1], [i + 1.5, 2], [i + 1, 2]] }));
  const suggestion = suggestPlanDetail(open(raw));
  expect(suggestion.stage).toBe('mid'); expect(suggestion.counts.furniture).toBe(0);
});

it('recognises a source furniture footprint and keeps unknown obstacle geometry conservative', () => {
  const raw = bare(); raw.obstacles = [{ id: 'source-table', level: 'L00', name: 'Meeting table', category: 'furniture', polygon: [[1, 11], [2, 11], [2, 12], [1, 12]] }];
  expect(suggestPlanDetail(open(raw)).counts.furniture).toBe(1);
  raw.obstacles[0].name = 'Object 34'; delete raw.obstacles[0].category;
  expect(suggestPlanDetail(open(raw)).counts.furniture).toBe(0);
});

it('accepts a valid single-room furnished plan without requiring an internal door', () => {
  const raw = bare();
  raw.rooms = [{ id: 'only', level: 'L00', tag: 'open-plan', capacity: 2, polygon: [[0, 0], [8, 0], [8, 6], [0, 6]] }];
  raw.doors = [{ id: 'entry', level: 'L00', segment: [[0, 2], [0, 3]] }];
  raw.entrances = [{ id: 'arrival', level: 'L00', door: 'entry', kind: 'street', arrival_share: 1 }];
  raw.obstacles = [{ id: 'source-table', level: 'L00', category: 'furniture', name: 'Table', polygon: [[2, 2], [3, 2], [3, 3], [2, 3]] }];
  raw.zones = []; raw.vertical_links = [];
  const suggestion = suggestPlanDetail(open(raw));
  expect(suggestion.stage).toBe('high'); expect(suggestion.topologyIncomplete).toBe(false);
  expect(suggestion.readinessIssues).toEqual([]);
});

it('suggests low for an explicitly marked programme study while allowing its valid existing topology', () => {
  const raw = bare(); raw.meta = { programme_only: true };
  const suggestion = suggestPlanDetail(open(raw));
  expect(suggestion.stage).toBe('low'); expect(suggestion.topologyIncomplete).toBe(false);
  expect(suggestion.reasons[0]).toContain('programme-only');
});

it('reports missing source outlines and arrivals without inventing a coarse movement model', () => {
  const opened = open(bare());
  opened.rawPlan = { rooms: [{ id: 'programme', tag: 'meeting', area_m2: 100 }] };
  const suggestion = suggestPlanDetail(opened);
  expect(suggestion.stage).toBe('low'); expect(suggestion.topologyIncomplete).toBe(true);
  expect(suggestion.limitations.join(' ')).toContain('cannot run the movement model');
  const disconnected = { ...open(bare()), plan: { ...opened.plan, entrances: [] } };
  expect(suggestPlanDetail(disconnected).topologyIncomplete).toBe(true);
});

it('lets the user correct the recommendation and calls confirmation only after an explicit click', async () => {
  const opened = open(bare()), onConfirm = vi.fn(), onBack = vi.fn(), before = JSON.stringify(opened);
  act(() => root.render(createElement(PlanIntakeReview, { opened, onConfirm, onBack })));
  expect(container.textContent).toContain('This looks like a mid-detail plan');
  expect(container.textContent).toContain('my-floor.plan.json'); expect(onConfirm).not.toHaveBeenCalled();
  act(() => container.querySelector<HTMLInputElement>('input[value=high]')!.click());
  expect(container.textContent).toContain('will not create furniture'); expect(onConfirm).not.toHaveBeenCalled();
  await act(async () => container.querySelector<HTMLButtonElement>('.intake-confirm')!.click());
  expect(onConfirm).toHaveBeenCalledExactlyOnceWith('high'); expect(JSON.stringify(opened)).toBe(before);
  act(() => container.querySelector<HTMLButtonElement>('.intake-back')!.click()); expect(onBack).toHaveBeenCalledOnce();
});

it('blocks incomplete topology even after a detail override, while keeping return to review available', () => {
  const opened = open(bare()); opened.rawPlan = { rooms: [] };
  const onConfirm = vi.fn(), onBack = vi.fn();
  act(() => root.render(createElement(PlanIntakeReview, { opened, onConfirm, onBack })));
  act(() => container.querySelector<HTMLInputElement>('input[value=high]')!.click());
  expect(container.querySelector<HTMLButtonElement>('.intake-confirm')!.disabled).toBe(true);
  expect(onConfirm).not.toHaveBeenCalled();
  act(() => container.querySelector<HTMLButtonElement>('.intake-back')!.click()); expect(onBack).toHaveBeenCalledOnce();
});

it('prevents duplicate confirmation while opening and allows retry after a registration error', async () => {
  let reject!: (error: Error) => void;
  const onConfirm = vi.fn(() => new Promise<void>((_, fail) => { reject = fail; }));
  act(() => root.render(createElement(PlanIntakeReview, { opened: open(bare()), onConfirm, onBack: vi.fn() })));
  const confirm = container.querySelector<HTMLButtonElement>('.intake-confirm')!;
  act(() => { confirm.click(); confirm.click(); });
  expect(onConfirm).toHaveBeenCalledOnce(); expect(confirm.disabled).toBe(true);
  await act(async () => reject(new Error('Could not save this plan')));
  expect(container.querySelector('[role=alert]')?.textContent).toBe('Could not save this plan');
  expect(confirm.disabled).toBe(false);
});
