// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { configHash, hashOf, loadPlan, resolveConfig, type Plan, type RunRecord } from '@behavior-sim/sim-core';
import { MapsWorkspace } from '../src/app/workspace/MapsWorkspace';
import { mapRoomEvidence, matchingMapModel, recordedMapReady } from '../src/app/workspace/mapEvidence';
import type { RunSession } from '../src/app/session';
import type { DesignModel } from '../src/app/design/model';

vi.mock('../src/app/diagnosis/StudyCanvas', () => ({ StudyCanvas: (p: {label:string; levels:string[];roomIds:string[]}) => createElement('canvas', { 'aria-label':p.label, 'data-levels':p.levels.join(','), 'data-rooms':p.roomIds.join(',') }) }));
vi.mock('../src/replay/Timeline', () => ({ Timeline: () => createElement('div', null, 'Actual replay controls') }));
const plan = loadPlan(JSON.parse(readFileSync(resolve(process.cwd(), '../../fixtures/plans/residential-floor.json'), 'utf8'))) as Plan;
const config = resolveConfig({run:{seed:1}});
const record = { run_id:'live-one', plan:{id:'test',hash:hashOf(plan)}, config:{hash:configHash(config)}, seed:1, build_hash:'live-build', warnings:[] } as unknown as RunRecord;
function session(phase: 'idle'|'running'|'done'|'error' = 'done') {
  return {plan,resolved:config,record:phase === 'done' ? record : null,events:[],snapshots:[],acc:[],state:{phase,t_s:100,message:'worker progress'},onChange:()=>()=>{}} as unknown as RunSession;
}
function model(): DesignModel { return {plan,config,n:1,seeds:[1],records:[record],runs:[{seed:1,held:{rooms:[{room:plan.rooms[0].id,level:plan.rooms[0].level,s:120}]}}]} as unknown as DesignModel; }
const props = (s:RunSession) => ({session:s,model:null,onDetailedMap:vi.fn(),onChange:vi.fn(),onRun:vi.fn(),busy:false,days:5});
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => { await act(async () => { roots.splice(0).forEach(r=>r.unmount()); }); document.body.innerHTML=''; });

it('withholds recorded overlays and numeric evidence during an unfinished recording', () => {
  const s = session('running');
  expect(recordedMapReady(s)).toBe(false);
  expect(mapRoomEvidence(s,null).every(r=>r.through===null&&r.dwellMin===null&&r.heldMin===null)).toBe(true);
  const html=renderToStaticMarkup(createElement(MapsWorkspace, props(s)));
  expect(html).toContain('Recorded day progress');
  expect(html).toContain('Await recording');
  expect(html).not.toContain('Actual replay controls');
  expect(html).not.toContain('Archived');
});

it('rejects evidence from another plan, settings, seed or build and never treats unavailable holds as zero', () => {
  const s=session();
  expect(recordedMapReady(s)).toBe(true);
  expect(matchingMapModel(s,model())).not.toBeNull();
  expect(mapRoomEvidence(s,model())[0].heldMin?.mean).toBe(2);
  for(const changed of [
    {...record,plan:{...record.plan,hash:'other'}},
    {...record,config:{hash:'other'}},
    {...record,seed:4},
  ]) expect(recordedMapReady({...s,record:changed} as RunSession)).toBe(false);
  expect(matchingMapModel(s,{...model(),records:[{...record,build_hash:'other-build'}]})).toBeNull();
  expect(matchingMapModel(s,{...model(),config:resolveConfig({run:{seed:1},occupancy:{k_meas:{default:.4,peak:.4}}})})).toBeNull();
  expect(mapRoomEvidence(s,{...model(),runs:[{seed:1} as never]}).every(r=>r.heldMin===null)).toBe(true);
});

it('counts recorded pass-throughs with the existing dwell exclusion rule', () => {
  const s=session(), door=plan.doors.find(d=>d.rooms.every(id=>plan.rooms.some(r=>r.id===id)))!;
  s.events=[{kind:'door_crossing',door:door.id,actor:1,t:10,dir:'ab'},{kind:'door_crossing',door:door.id,actor:2,t:11,dir:'ab'}, {kind:'dwell',room:door.rooms[1],actor:2,t0:20,t1:80}] as RunSession['events'];
  const r=mapRoomEvidence(s,null).find(r=>r.id===door.rooms[1]);
  expect(r?.through).toBe(1);
  expect(r?.dwellMin).toBe(1);
  expect(r?.heldMin).toBeNull();
});

it('changes floors and rooms using the actual plan and opens the selected room for a change', async () => {
  (globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);roots.push(root);
  const p=props(session());
  await act(async()=>root.render(createElement(MapsWorkspace,p)));
  const floor=host.querySelector<HTMLSelectElement>('[aria-label="Map floor"]')!;
  expect(floor.options.length).toBeGreaterThan(1);
  await act(async()=>{floor.value='1';floor.dispatchEvent(new Event('change',{bubbles:true}));});
  const room=host.querySelector<HTMLSelectElement>('[aria-label="Map room"]')!;
  const next=room.options[room.options.length-1].value;
  await act(async()=>{room.value=next;room.dispatchEvent(new Event('change',{bubbles:true}));});
  expect(host.querySelector('canvas')?.getAttribute('data-rooms')).toBe(next);
  await act(async()=>{[...host.querySelectorAll('button')].find(b=>b.textContent?.includes('Try a change'))!.click();});
  expect(p.onChange).toHaveBeenCalledWith(next);
  await act(async()=>{[...host.querySelectorAll('button')].find(b=>b.textContent?.includes('What happens here?'))!.click();});
  expect(host.textContent).toContain('Actual replay controls');
  await act(async()=>{[...host.querySelectorAll('button')].find(b=>b.textContent==='Visibility')!.click();});
  expect(p.onDetailedMap).toHaveBeenCalledWith('see');
});

it('shows the real error and offers a retry without fake progress', () => {
  const s=session('error');s.state.message='Worker could not load the plan';
  const html=renderToStaticMarkup(createElement(MapsWorkspace,props(s)));
  expect(html).toContain('Worker could not load the plan');
  expect(html).toContain('Retry simulation');
  expect(html).not.toContain('<progress');
});

it('maps actual crowd-related room totals and keeps missing stops distinct from zero', async () => {
  (globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
  vi.stubGlobal('ResizeObserver',class {observe(){} disconnect(){}});
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);roots.push(root);
  const p=props(session());
  await act(async()=>root.render(createElement(MapsWorkspace,p)));
  await act(async()=>{[...host.querySelectorAll('button')].find(b=>b.textContent?.includes('Where do they stop?'))!.click();});
  expect(host.textContent).toContain('Crowd-stop map awaits matching completed room evidence');
  expect(host.querySelector('[aria-label="Modeled crowd stops by room, person-minutes per day"]')).toBeNull();
  await act(async()=>root.render(createElement(MapsWorkspace,{...p,model:model()})));
  expect(host.textContent).toContain('person-min/day · mean per room over 1 day');
  expect(host.textContent).toContain('Whole-room shading; not the location of individual stops');
  expect(host.querySelector('[aria-label="Modeled crowd stops by room, person-minutes per day"]')).not.toBeNull();
  vi.unstubAllGlobals();
});

