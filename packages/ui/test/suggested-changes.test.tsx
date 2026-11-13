// @vitest-environment jsdom
// Suggestions-first navigation regressions, independent of phase gate files.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configHash, hashOf, loadPlan, resolveConfig, type Plan } from '@behavior-sim/sim-core';
import { SuggestedChanges } from '../src/app/workspace/SuggestedChanges';
import { suggestedChanges } from '../src/app/workspace/suggestionOptions';
import { StudyComparisons } from '../src/app/diagnosis/studyComparison';
import { SeedSet } from '../src/app/design/seedSet';
import type { DesignModel } from '../src/app/design/model';
import type { Diagnosis, Move, Problem } from '../src/app/diagnosis/derive';

vi.mock('../src/app/diagnosis/StudyCanvas', () => ({ StudyCanvas: ({ plan, label }: { plan: Plan; label: string }) => createElement('div', {role:'img', 'aria-label':label, 'data-plan':hashOf(plan)}) }));
(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT = true;
const here = import.meta.url;
const raw = JSON.parse(readFileSync(new URL('../../../fixtures/layout/rooms.json', here), 'utf8'));
const plan = loadPlan(raw) as Plan, config = {run:{seed:7,duration_s:60}};
const screen: Move = {title:'Screen the walkway',effect:'Test a quieter edge',action:{kind:'element',preset:'screen',level:plan.levels[0].id,segment:[[1,1],[2,1]],note:'test'}};
const problem = {id:'held',rank:1,tag:'Open plan',title:'Crowding at work',why:'Recorded crowding',rooms:[{id:'op',role:'selected'}],level:plan.levels[0].id,moves:[screen]} as Problem;
const diagnosis = {problems:[problem],header:{plan_hash:hashOf(plan),config_hash:configHash(resolveConfig(config)),library_hash:'test'}} as Diagnosis;
let root: Root, container: HTMLDivElement, controller: StudyComparisons;
const onEditor = vi.fn(), noop = () => {};
const render = (diag = diagnosis) => act(() => root.render(createElement(SuggestedChanges,{plan,rawPlan:raw,diagnosis:diag,comparisons:controller,onEditor,onResults:noop})));
const click = (text:string) => act(() => { const button = [...container.querySelectorAll('button')].find(b => b.textContent?.includes(text)); expect(button, text).toBeDefined(); button!.click(); });
beforeEach(() => {
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  const base = new SeedSet(raw,config,[7,9,11]); base.plan=plan; base.model={} as DesignModel; base.state.phase='done';
  controller = new StudyComparisons(base);
  vi.spyOn(SeedSet.prototype,'run').mockImplementation(async function(this:SeedSet){this.state.phase='running';return this;});
});
afterEach(() => {act(() => root.unmount()); controller.dispose(); container.remove();vi.restoreAllMocks();onEditor.mockReset();});

it('offers only concrete validated edits and deduplicates identical geometry', () => {
  const moves: Move[] = [screen, {...screen,title:'Duplicate screen'}, {title:'Keep',effect:'',action:null}, {title:'Needs a new plan',effect:'',action:{kind:'new-plan',note:'needs a new plan option (not a what-if)'}}, {...screen,title:'Invalid preset',action:{...screen.action!,kind:'element',preset:'missing'} as Move['action']}];
  const before=JSON.stringify({plan,raw});
  const choices=suggestedChanges(plan,raw,{...problem,moves});
  expect(choices).toHaveLength(1); expect(choices[0].preview.variant!.edits).toHaveLength(1);
  expect(choices[0].key).toBe(hashOf(choices[0].preview.plan));
  expect(JSON.stringify({plan,raw})).toBe(before);
});
it.each(['loading', 'invalid', 'unavailable'] as const)('shows %s recovery status even with no retained decision', status => {
  controller.persistenceStatus = status;
  render();
  expect(controller.retained).toBeNull();
  expect(container.querySelector('[role="status"]')?.textContent).toBe(controller.persistenceMessage);
  const retain = [...container.querySelectorAll('button')].find(button => button.textContent === 'Retain original for review')!;
  expect(retain.disabled).toBe(status === 'loading');
  if (status === 'loading') {
    click('Screen the walkway');
    const buttons = [...container.querySelectorAll('.study-retain button')];
    expect(buttons).toHaveLength(2);
    expect(buttons.every(button => (button as HTMLButtonElement).disabled)).toBe(true);
    expect(container.querySelector('.study-retain')!.textContent).not.toContain('No decision kept yet');
  }
});
it('previews exact geometry without running or changing the manual draft, and toggles back to the original', () => {
  render(); expect(container.querySelector('[data-plan]')!.getAttribute('data-plan')).toBe(hashOf(plan));
  click('Screen the walkway');
  const expected=suggestedChanges(plan,raw,problem)[0].key;
  expect(container.querySelector('[data-plan]')!.getAttribute('data-plan')).toBe(expected);
  expect(controller.runs.size).toBe(0); expect(onEditor).not.toHaveBeenCalled();
  click('Original'); expect(container.querySelector('[data-plan]')!.getAttribute('data-plan')).toBe(hashOf(plan));
  const undo = [...container.querySelectorAll('button')].find(button => button.textContent === 'Undo preview')!;
  undo.focus(); expect(document.activeElement).toBe(undo);
  click('Undo preview');expect(container.textContent).toContain('Your original is the starting point');
  expect(document.activeElement?.textContent).toContain('Keep the original');
  expect(document.activeElement?.getAttribute('aria-pressed')).toBe('true');
});
it('runs only the selected validated option on the original scenario and seeds', () => {
  render();click('Screen the walkway');
  const button=[...container.querySelectorAll('button')].find(b=> /Test original vs option|Run comparison/.test(b.textContent??''));
  expect(button).toBeDefined();act(()=>button!.click());
  const run=[...controller.runs.values()][0];
  expect(run.key).toBe(suggestedChanges(plan,raw,problem)[0].key);
  expect(run.set.config).toBe(config);expect(run.set.seeds).toEqual([7,9,11]);
  expect(hashOf(loadPlan(run.set.rawPlan))).toBe(run.key);
  expect(controller.retained).toBeNull();
});
it('restores the selected preview after navigating away within the same study', () => {
  render();click('Screen the walkway');
  const selected=container.querySelector('[data-plan]')!.getAttribute('data-plan');
  act(()=>root.render(null));render();
  expect(container.querySelector('[data-plan]')!.getAttribute('data-plan')).toBe(selected);
  expect(container.textContent).toContain('Preview first. Compare second.');
  expect(controller.retained).toBeNull();
});
it('clears a preview after a scenario identity change and withholds comparison on mismatched evidence', () => {
  render();click('Screen the walkway');
  render({...diagnosis,header:{...diagnosis.header!,config_hash:'other-scenario'}});
  expect(container.querySelector('[data-plan]')!.getAttribute('data-plan')).toBe(hashOf(plan));
  click('Screen the walkway');expect(container.textContent).toContain('matching plan and scenario evidence');
  expect([...container.querySelectorAll('button')].some(b=> /Test original vs option|Run comparison/.test(b.textContent??''))).toBe(false);
});
it('does not attribute another plans findings to the current geometry', () => {
  render({...diagnosis,header:{...diagnosis.header!,plan_hash:'another-plan'}});
  expect(container.textContent).not.toContain('Screen the walkway');
  expect(container.textContent).toContain('No finding with a suggested adjustment');
});
it('retains original with its finding and room identity and separates later previews', () => {
  render();click('Retain original for review');
  expect(controller.retained).toEqual({kind:'base',findingId:'held',roomIds:['op']});
  click('Screen the walkway');expect(controller.retained?.kind).toBe('base');
  expect(container.textContent).toContain('Original retained');
  click('Open manual editor'); expect(onEditor).toHaveBeenLastCalledWith(problem);
  click('Adjust this suggested move');expect(onEditor).toHaveBeenLastCalledWith(problem,screen);
});
