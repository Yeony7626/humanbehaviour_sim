// @vitest-environment jsdom
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { loadPlan, type Plan } from '@behavior-sim/sim-core';
import type { RunSession } from '../src/app/session';
import { SetupWorkspace } from '../src/app/workspace/SetupWorkspace';

vi.mock('../src/app/diagnosis/StudyCanvas', () => ({ StudyCanvas: (p:{plan:Plan;levels:string[];label:string}) => <canvas aria-label={p.label} data-plan={p.plan.id} data-levels={p.levels.join(',')} /> }));
const plan = loadPlan(JSON.parse(readFileSync(resolve(process.cwd(),'../../fixtures/plans/residential-floor.json'),'utf8'))) as Plan;
const roots:ReturnType<typeof createRoot>[]=[];
afterEach(async()=>{await act(async()=>roots.splice(0).forEach(root=>root.unmount()));document.body.innerHTML='';});

it('shows source geometry, retains people inputs across steps, and runs the selected setup',async()=>{
  (globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);roots.push(root);
  const onRun=vi.fn(),onImport=vi.fn();
  function Controls(){const [draft,setDraft]=useState('Monday');return <button onClick={()=>setDraft('Friday')}>Weekday: {draft}</button>;}
  await act(async()=>root.render(createElement(SetupWorkspace,{session:{plan} as RunSession,controls:<Controls/>,exports:null,changed:true,onImport,onRun,onStudy:vi.fn(),onReport:vi.fn(),onClose:vi.fn(),runSummary:<p>Friday · 50% attendance · 5 days</p>})));
  const click=async(text:string)=>{await act(async()=>{[...host.querySelectorAll('button')].find(b=>b.textContent?.includes(text))!.click();});};
  expect(host.querySelector('canvas')?.getAttribute('data-plan')).toBe(plan.id);
  expect(host.textContent).toContain(`${plan.rooms.length} spaces`);
  expect(host.textContent).toContain('Settings have changed');
  await click('People & day');await click('Weekday: Monday');await click('Check plan');await click('People & day');
  expect(host.textContent).toContain('Weekday: Friday');
  await click('Next: review and run');
  expect(host.textContent).toContain('Friday · 50% attendance · 5 days');
  expect(host.querySelector('[aria-current="step"]')?.textContent).toContain('Run');
  await click('Run with these settings');expect(onRun).toHaveBeenCalledOnce();
  await click('Source');expect(onImport).toHaveBeenCalledOnce();
});
