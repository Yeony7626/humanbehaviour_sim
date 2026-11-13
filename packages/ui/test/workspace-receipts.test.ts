// @vitest-environment jsdom
// Non-gate receipt regressions: actual ARCH540 geometry and readable applied scope.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { loadPlan, resolveConfig, type Plan } from '@behavior-sim/sim-core';
import { previewMove, seatingChange } from '../src/app/diagnosis/movePreview';
import { geometryReceipt } from '../src/app/workspace/geometryReceipt';
import { appliedScenarioLines } from '../src/app/workspace/scenarioReceipt';
import { officeWorkdayConfig, workspaceConfig } from '../src/app/workspace/settings';
import { readReviewNote, saveReviewNote } from '../src/app/workspace/reviewNote';

const raw = JSON.parse(readFileSync(resolve(process.cwd(), '../../fixtures/plans/arch540-a-private-offices.json'), 'utf8'));
const plan = loadPlan(raw) as Plan;
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

it('identifies the actual screen dimensions, endpoints, source ID and affected room', () => {
  const preview = previewMove(plan, raw, { title: 'Screen', effect: '', action: { kind: 'element', preset: 'screen', level: 'L02', segment: [[45.651, 49.421], [48.851, 49.421]], note: '' } });
  expect(preview.plan).not.toBeNull();
  const receipt = geometryReceipt(plan, preview.plan!);
  expect(receipt).toHaveLength(1);
  for (const text of ['v-screen-1', 'L02-open-e-n', '3.2 m long', '(45.651, 49.421) → (48.851, 49.421)', 'height 1.5 m']) expect(receipt[0]).toContain(text);
});

it('reports all six removed pod objects while distinguishing the unchanged 91 modelled desks', () => {
  const preview = previewMove(plan, raw, { title: 'Clear walkway', effect: '', action: { kind: 'plan-edit', template: 'clear-walkway', params: { room: 'L02-open-e-n', width: 1.6, route: [[42.118, 49.421], [52.383, 49.421]] } } });
  expect(preview.plan).not.toBeNull();
  const receipt = geometryReceipt(plan, preview.plan!);
  expect(receipt).toHaveLength(6);
  for (const id of ['L02-pod-e-n-r1-1-bot', 'L02-pod-e-n-r1-2-bot', 'L02-pod-e-n-r1-3-bot', 'L02-pod-e-n-r2-1-top', 'L02-pod-e-n-r2-2-top', 'L02-pod-e-n-r2-3-top']) {
    expect(receipt.some(line => line.includes(`[${id}]`) && line.includes('Removed furniture / obstacle') && line.includes('vertices'))).toBe(true);
  }
  const cost = seatingChange(plan, preview.plan);
  expect(cost).toContain('6 drawn furniture / obstacle objects removed');
  expect(cost).toContain('91 modelled desk destinations unchanged');
  expect(cost).toContain('Simulation room capacity unchanged');
  expect(cost).toContain('destinations do not prove usable desks remain');
  expect(cost).not.toContain('91 desks retained');
  expect(plan.obstacles).toHaveLength(71);
});

it('uses the actual duration for short runs and distinguishes repeated samples from work shifts', () => {
  const config = resolveConfig({ preset: 'office', scenario: { weekday: 'fri', occupancy_fraction: .5 }, run: { seed: 1, duration_s: 10800, walk_cell_m: .25 } });
  const text = appliedScenarioLines(config, [1, 2], 2).join('\n');
  for (const expected of ['Friday', '50% attendance', 'office preset', '07:00–10:00', '10800 s', '0.25 m', '2 completed simulated days of 2 requested', 'seeds 1, 2', 'not consecutive calendar dates', 'does not impose an eight-hour workday']) expect(text).toContain(expected);
  expect(text).not.toContain('19:00');
});

it('receipts applied route shares alongside the bounded workday and retains source/script scope', () => {
  const source = officeWorkdayConfig({ run: { seed: 1 } }, raw);
  const applied = resolveConfig(workspaceConfig(source, { stepFree: .2 }));
  const receipt = appliedScenarioLines(applied, [1], 1).join('\n');
  for (const phrase of ['7.5–8 h', '30–60 min', '08:00–08:30', 'occupant 20%', 'visitor 20%', 'staff 20%', 'require lift routes', 'Public customers', 'residential visitors', '5%', '2.25 to 2', 'not identities']) expect(receipt).toContain(phrase);
  expect(applied.parameters.office_day).toEqual(resolveConfig(source).parameters.office_day);
  const scripted = resolveConfig({ ...source, population: { actors: [{ arrive_s: 0, agenda: [], always_lift: true }] } });
  expect(appliedScenarioLines(scripted, [1], 1).join('\n')).toContain('explicitly scripted people retain their supplied route flags');
});

it('restores notes only for their exact evidence scope and reports quota or corrupt storage honestly', () => {
  expect(saveReviewNote('plan-config-seeds-build', 'Keep screen; review actual workstations.')).toBe('saved');
  expect(readReviewNote('plan-config-seeds-build')).toEqual({ note: 'Keep screen; review actual workstations.', status: 'saved' });
  expect(readReviewNote('different-config').note).toBe('');
  expect(saveReviewNote(null, 'not scoped')).toBe('session');
  localStorage.setItem('corrupt:review-note:v1', '{"note":12}');
  expect(readReviewNote('corrupt').status).toBe('invalid');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
  expect(saveReviewNote('plan-config-seeds-build', 'new note')).toBe('unavailable');
  expect(readReviewNote('plan-config-seeds-build').note).toBe('Keep screen; review actual workstations.');
});
