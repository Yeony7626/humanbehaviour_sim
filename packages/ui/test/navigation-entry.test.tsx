// @vitest-environment jsdom
import { act, createElement, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const tracked = vi.hoisted(() => ({ mounts: 0, unmounts: 0 }));
vi.mock('../src/app/App', () => ({ App: (p: {onImport:()=>void;onHome:()=>void}) => {
  const [draft, setDraft] = useState(0);
  useEffect(() => { tracked.mounts++; return () => { tracked.unmounts++; }; }, []);
  return <div data-testid="studio"><output>{draft}</output><button onClick={()=>setDraft(draft+1)}>Change draft</button><button onClick={p.onImport}>Open source</button><button onClick={p.onHome}>Home</button></div>;
} }));
vi.mock('../src/app/landing/LandingPage', () => ({ LandingPage: (p:{onOpenPlan:()=>void;onOpenStudio:()=>void}) => <><button onClick={p.onOpenPlan}>Open your plan</button><button onClick={()=>p.onOpenStudio()}>Example</button></> }));
vi.mock('../src/app/TestPage', () => ({TestPage:()=>null}));
vi.mock('../src/debug/DebugView', () => ({DebugView:()=>null}));
vi.mock('../src/import/pdf/PdfIntake', () => ({ PdfIntake: (p:{onOpen:(x:unknown)=>void;onCancel:()=>void}) => {
  const [correction,setCorrection]=useState(0);
  return <><output data-testid="correction">{correction}</output><button onClick={()=>setCorrection(correction+1)}>Correct room</button><button onClick={()=>p.onOpen({file:'drawing.pdf',hash:'test'})}>Review PDF</button><button onClick={p.onCancel}>Cancel PDF</button></>;
} }));
vi.mock('../src/import/native/NativeIntake', () => ({NativeIntake:(p:{onCancel:()=>void})=><button onClick={p.onCancel}>Cancel model</button>}));
vi.mock('../src/app/workspace/PlanIntakeReview', () => ({PlanIntakeReview:(p:{onBack:()=>void;onConfirm:(d:string)=>void})=><><button onClick={p.onBack}>Back to correction</button><button onClick={()=>p.onConfirm('mid')}>Accept reviewed plan</button></>}));
vi.mock('../src/app/workspace/planDetail', () => ({suggestPlanDetail:()=>({topologyIncomplete:false})}));
vi.mock('../src/import/registerPlan', () => ({registerImportedPlan:async()=> 'imported-test'}));
import { Application } from '../src/main';

let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
beforeEach(() => {
  (globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
  vi.stubGlobal('scrollTo',vi.fn()); tracked.mounts=0;tracked.unmounts=0;
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());document.body.innerHTML='';vi.unstubAllGlobals();});
async function render(search='') { window.history.replaceState({},'',`/${search}`);await act(async()=>root.render(createElement(Application))); }
async function click(text:string) { await act(async()=>{const b=[...host.querySelectorAll('button')].find(b=>b.textContent===text || b.textContent?.startsWith(text));expect(b, text).toBeTruthy();b!.click();}); }

it('keeps an existing study mounted through source choice, cancellation and internal history',async()=>{
  await render('?scene=arch540-a&panel=maps&map=walk');
  await click('Change draft');await click('Open source');
  expect(host.querySelector('[data-testid="studio"]')?.parentElement?.hidden).toBe(true);
  expect(host.textContent).toContain('Prepared plan JSON');
  await click('Return to your study');
  expect(window.location.search).toBe('?scene=arch540-a&panel=maps&map=walk');
  expect(host.querySelector('[data-testid="studio"] output')?.textContent).toBe('1');
  await act(async()=>{window.history.pushState({},'','?scene=arch540-a&panel=change');window.dispatchEvent(new PopStateEvent('popstate'));});
  expect(tracked.mounts).toBe(1);expect(tracked.unmounts).toBe(0);
});

it('keeps PDF corrections through review and enters setup after acceptance',async()=>{
  await render();await click('Open your plan');await click('PDF drawing');
  expect(tracked.mounts).toBe(0);
  await click('Correct room');await click('Review PDF');await click('Back to correction');
  expect(host.querySelector('[data-testid="correction"]')?.textContent).toBe('1');
  await click('Review PDF');await click('Accept reviewed plan');
  expect(new URLSearchParams(window.location.search).get('workspace')).toBe('setup');
  expect(new URLSearchParams(window.location.search).get('scene')).toBe('imported-test');
  expect(new URLSearchParams(window.location.search).get('detail')).toBe('mid');
  expect(tracked.mounts).toBe(1);
});

it('returns from a model intake to the common source chooser',async()=>{
  await render();await click('Open your plan');await click('Rhino / Revit model');await click('Cancel model');
  expect(window.location.search).toBe('?panel=source');expect(host.textContent).toContain('Prepared plan JSON');
});
