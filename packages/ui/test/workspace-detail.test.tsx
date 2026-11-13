// @vitest-environment jsdom
// Workspace regression checks, separate from the phase gates.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { hashOf, loadPlan, type Plan } from '@behavior-sim/sim-core';
import { DetailWorkspace, type DetailStage } from '../src/app/workspace/DetailWorkspace';
import { matchingBaseSet, programmeAreas, roomDrawing } from '../src/app/workspace/detailGeometry';
import { WhatIfCtl } from '../src/whatif/run';
import { GazeRun } from '../src/gaze/store';
import { SeedSet } from '../src/app/design/seedSet';
import type { DesignModel } from '../src/app/design/model';
import type { RunSession } from '../src/app/session';

vi.mock('../src/app/diagnosis/StudyCanvas', () => ({ StudyCanvas: ({ plan, label }: { plan: Plan; label: string }) => createElement('div', { role: 'img', 'aria-label': label, 'data-elements': plan.obstacles.length }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const here = import.meta.url;
const raw = JSON.parse(readFileSync(new URL('../../../fixtures/layout/rooms.json', here), 'utf8'));
const plan = loadPlan(raw) as Plan;
const config = { run: { seed: 7, duration_s: 60 } };
let root: Root, container: HTMLDivElement, ctl: WhatIfCtl, baseSet: SeedSet;
const noop = () => {};
const session = { plan, onChange: () => noop } as unknown as RunSession;
const render = (stage: DetailStage = 'mid') => act(() => root.render(createElement(DetailWorkspace, { stage, onStage: noop, session, ctl, baseSet, onEditor: noop, onResults: noop })));
const button = (text: string) => [...container.querySelectorAll('button')].find(b => b.textContent?.includes(text))!;
const click = (text: string) => act(() => button(text).click());
const select = (label: string, value: string) => act(() => {
  const input = [...container.querySelectorAll('label')].find(el => el.textContent?.startsWith(label))!.querySelector('select')!;
  input.value = value; input.dispatchEvent(new Event('change', { bubbles: true }));
});
beforeEach(() => {
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  ctl = new WhatIfCtl(plan, raw, config, { build_hash: 'test' }, new GazeRun(raw, config, {}));
  baseSet = new SeedSet(raw, config, [7, 9, 11]);
  baseSet.plan = plan; baseSet.model = { records: [] } as unknown as DesignModel; baseSet.state.phase = 'done';
  vi.spyOn(SeedSet.prototype, 'run').mockImplementation(async function (this: SeedSet) { this.state.phase = 'running'; return this; });
});
afterEach(() => { act(() => root.unmount()); container.remove(); ctl.dispose(); vi.restoreAllMocks(); });

it('measures programme areas from actual polygons and preserves inputs in the unfurnished projection', () => {
  const before = JSON.stringify(plan), groups = programmeAreas(plan, ['L00']);
  expect(groups.find(g => g.id === 'work')?.area).toBe(172);
  expect(groups.find(g => g.id === 'circulation')?.area).toBe(44);
  expect(groups.find(g => g.id === 'meeting')?.area).toBeCloseTo(17.28);
  const drawing = roomDrawing(plan);
  expect(drawing.rooms).toBe(plan.rooms); expect(drawing.doors).toBe(plan.doors);
  expect(drawing.obstacles).toHaveLength(0); expect(drawing.targets).toHaveLength(0);
  expect(JSON.stringify(plan)).toBe(before);
});

it('changes detail and selected room without changing the source model or creating a variant', () => {
  const before = JSON.stringify({ plan, raw });
  render('low'); select('Study room', 'mtg'); render('mid'); render('high');
  expect(ctl.variant.edits).toHaveLength(0);
  expect(JSON.stringify({ plan, raw })).toBe(before);
  expect(container.textContent).toContain('Detail is not simulation fidelity');
  expect(container.querySelector('[data-elements]')?.getAttribute('data-elements')).toBe(String(plan.obstacles.length));
});

it('reassigns a selected room programme through validation, with a real area transfer', () => {
  render('low'); select('Study room', 'mtg'); select('Room programme', 'amenity');
  expect(ctl.ev.errors).toEqual([]);
  expect(ctl.shown.rooms.find(r => r.id === 'mtg')?.tag).toBe('amenity');
  const before = programmeAreas(plan, ['L00']), after = programmeAreas(ctl.shown, ['L00']);
  expect(after.find(g => g.id === 'meeting')?.area).toBe(0);
  expect(after.find(g => g.id === 'social')!.area - before.find(g => g.id === 'social')!.area).toBeCloseTo(17.28);
  expect(plan.rooms.find(r => r.id === 'mtg')?.tag).toBe('meeting');
  expect(container.textContent).toContain('not been measured');
});

it('keeps the initially displayed room selected after changing its programme and undoing', () => {
  const reordered = structuredClone(raw);
  reordered.rooms.sort((a: { id: string }, b: { id: string }) => Number(a.id === 'corr') - Number(b.id === 'corr'));
  ctl.dispose();
  ctl = new WhatIfCtl(loadPlan(reordered) as Plan, reordered, config, { build_hash: 'test' }, new GazeRun(reordered, config, {}));
  render('low');
  const value = (label: string) => [...container.querySelectorAll('label')].find(el => el.textContent?.startsWith(label))!.querySelector('select')!.value;
  expect(value('Study room')).toBe('corr');
  select('Room programme', 'other');
  expect(value('Study room')).toBe('corr');
  expect(value('Room programme')).toBe('other');
  click('Undo last edit');
  expect(value('Study room')).toBe('corr');
  expect(value('Room programme')).toBe('corridor');
  select('Room programme', 'amenity');
  expect(ctl.shown.rooms.find(r => r.id === 'corr')?.tag).toBe('amenity');
  expect(ctl.shown.rooms.find(r => r.id === 'mtg')?.tag).toBe('meeting');
});

it('moves a shared corridor edge with its doors, and shows the measured area trade-off', () => {
  render(); click('Apply room-edge move');
  expect(ctl.variant.edits[0]).toEqual({ op: 'move_edge', kind: 'room', id: 'corr', edge: 0, offset_m: 0.25 });
  expect(ctl.ev.errors).toEqual([]);
  const after = programmeAreas(ctl.shown, ['L00']);
  expect(after.find(g => g.id === 'circulation')?.area).toBeCloseTo(49.5);
  expect(ctl.shown.doors.find(d => d.id === 'd-op')!.segment[0][1]).toBe(7.75);
  expect(after.reduce((sum, g) => sum + g.area, 0)).toBeCloseTo(programmeAreas(plan, ['L00']).reduce((sum, g) => sum + g.area, 0));
  expect(container.querySelector('table')?.textContent).toContain('+5.5 m²');
});

it('runs the exact applied plan on matching seeds and invalidates its displayed evidence after a further edit', () => {
  render(); click('Apply room-edge move'); click('Run variant');
  const run = ctl.tier2Run()!;
  expect(run).not.toBeNull(); expect(run.seeds).toEqual([7, 9, 11]); expect(run.quick_seed).toBe(7);
  expect(hashOf(loadPlan(run.set.rawPlan))).toBe(hashOf(ctl.shown));
  expect(run.set.config).toBe(config);
  expect(container.textContent).toContain('simulation in progress');
  click('Apply room-edge move');
  expect(ctl.tier2Run()).toBeNull();
  expect(container.textContent).toContain('not been measured');
  expect(container.textContent).not.toContain('simulation in progress');
});

it('surfaces invalid geometry and disables simulation instead of presenting the base drawing as a valid proposal', () => {
  render(); act(() => ctl.edit({ op: 'move_edge', kind: 'room', id: 'corr', edge: 0, offset_m: 100 }));
  expect(ctl.ev.errors.length).toBeGreaterThan(0);
  expect(container.querySelector('[role=alert]')?.textContent).toContain(ctl.ev.errors[0].message);
  expect(container.textContent).toContain('Proposal needs correction');
  expect(button('Run variant').disabled).toBe(true);
  expect(container.querySelector('table')?.textContent).toContain('Invalid proposal');
  click('Undo last edit'); expect(ctl.ev.errors).toEqual([]);
});

it('withholds a run until the existing plan has evidence for the same scenario', () => {
  expect(matchingBaseSet(ctl, baseSet)).toBe(true);
  const other = new SeedSet(raw, { run: { seed: 7, duration_s: 120 } }, [7, 9, 11]);
  expect(matchingBaseSet(ctl, other)).toBe(false);
  baseSet = other; render(); click('Apply room-edge move');
  expect(button('Run variant').disabled).toBe(true);
  expect(container.textContent).toContain('establish matching days');
});

it('applies a furnished element move and keeps separately drawn places unchanged', () => {
  render('high'); const element = ctl.shown.obstacles[0], before = element.polygon?.[0] ?? element.segment![0];
  click('Apply element move');
  expect(ctl.variant.edits[0]).toEqual({ op: 'move', id: element.id, translate: [0.25, 0] });
  expect(ctl.ev.errors).toEqual([]);
  const moved = ctl.shown.obstacles.find(o => o.id === element.id)!;
  expect((moved.polygon?.[0] ?? moved.segment![0])[0]).toBeCloseTo(before[0] + 0.25);
  expect(ctl.shown.targets).toEqual(plan.targets);
});

it('does not show cached proposal evidence against a different list of baseline days', () => {
  render(); click('Apply room-edge move'); click('Run variant');
  baseSet = new SeedSet(raw, config, [7, 8, 9]);
  baseSet.model = { records: [] } as unknown as DesignModel; baseSet.state.phase = 'done';
  render();
  expect(container.textContent).toContain('saved comparison uses different days');
  expect(container.textContent).not.toContain('simulation in progress');
  expect(container.querySelector('[data-testid=whatif-tier2]')).toBeNull();
});
