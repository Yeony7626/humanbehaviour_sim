// Non-gate regression tests: inline runs must test exactly the drawn option, without changing the editor draft.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { hashOf, loadPlan, type Plan } from '@behavior-sim/sim-core';
import { SeedSet } from '../src/app/design/seedSet';
import type { DesignModel } from '../src/app/design/model';
import { previewMove } from '../src/app/diagnosis/movePreview';
import { StudyComparisons, studyRunLabel } from '../src/app/diagnosis/studyComparison';
import { ComparisonControl, measuredDelta, measuredValue } from '../src/app/diagnosis/ComparisonControl';
import type { VariantComparison } from '../src/app/diagnosis/variantCards';
import * as comparisonModule from '../src/app/diagnosis/variantCards';

const raw = JSON.parse(readFileSync(new URL('../../../fixtures/layout/rooms.json', import.meta.url), 'utf8'));
const plan = loadPlan(raw) as Plan;
const preview = (x = 1) => previewMove(plan, raw, { title:'Screen', effect:'Test', action:{kind:'element',preset:'screen',level:plan.levels[0].id,segment:[[x,1],[x+1,1]],note:'Test'} });
function setup(seeds = [7, 9, 11, 13, 15]) {
  const base = new SeedSet(raw, {run:{seed:7,duration_s:60}}, seeds);
  base.plan = plan; base.model = {} as DesignModel; base.state.phase = 'done';
  const created: SeedSet[] = [];
  const notify: (() => void)[] = [];
  const baseNotify: (() => void)[] = [];
  vi.spyOn(base,'onChange').mockImplementation(cb => {baseNotify.push(cb);return () => {};});
  const factory = vi.fn((stated: unknown, b: SeedSet, env: {build_hash?:string;engine?:string}) => {
    const set = new SeedSet(stated, b.config, [...b.seeds], env);
    vi.spyOn(set,'run').mockImplementation(async () => { set.state.phase = 'running'; return set; });
    vi.spyOn(set,'cancel'); created.push(set); return set;
  });
  const hooked = (...args: Parameters<typeof factory>) => {
    const set=factory(...args); vi.spyOn(set,'onChange').mockImplementation(cb => {notify.push(cb);return () => {};}); return set;
  };
  return {base,created,factory,notify,baseNotify,ctl:new StudyComparisons(base,{build_hash:'same-build',engine:'test'},hooked)};
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it('runs the exact drawn geometry with the base configuration, ordered seeds and build; leaves inputs and saved draft alone', () => {
  const {ctl,base,factory} = setup(), p = preview();
  const before = JSON.stringify({raw,plan,p});
  const saved = vi.fn(); vi.stubGlobal('localStorage', {setItem:saved});
  const r = ctl.run(p,'Screen')!;
  expect(hashOf(loadPlan(r.set.rawPlan))).toBe(hashOf(p.plan));
  expect(r.set.config).toBe(base.config);
  expect(r.set.seeds).toEqual([7,9,11,13,15]);
  expect(r.set.seeds).not.toBe(base.seeds);
  expect(factory.mock.calls[0][2]).toEqual({build_hash:'same-build',engine:'test'});
  expect(JSON.stringify({raw,plan,p})).toBe(before);
  expect(saved).not.toHaveBeenCalled();
  expect(r.plan).not.toBe(p.plan);
  ctl.dispose();
});
it('keeps results attached to their drawing and prevents duplicate or concurrent runs', () => {
  const {ctl,factory} = setup(), a=preview(), b=preview(3);
  const r=ctl.run(a,'B')!;
  expect(ctl.get(b.plan)).toBeUndefined();
  expect(ctl.run(a,'B')).toBe(r);
  expect(ctl.run(b,'C')).toBeNull();
  expect(factory).toHaveBeenCalledTimes(1);
  r.set.state.phase='done';
  expect(ctl.run(b,'C')).not.toBeNull();
  expect(ctl.get(a.plan)).toBe(r);
  ctl.dispose();
});
it('cancels and retries with a fresh set and keeps prior partial evidence explicitly stopped', () => {
  const {ctl,created} = setup(), p=preview(), r=ctl.run(p,'B')!;
  r.set.quick = {model:{} as DesignModel,findings:[],k:1};
  ctl.cancel(r);
  expect(created[0].cancel).toHaveBeenCalledOnce();
  expect(ctl.active).toBeUndefined();
  expect(studyRunLabel(r)).toBe('Stopped · 1 of 5 days analysed');
  const next=ctl.run(p,'B')!;
  expect(next).not.toBe(r);
  expect(next.set.stageK).toBe(0);
  expect(ctl.get(p.plan)).toBe(next);
  ctl.dispose();
});
it('withholds runs for missing geometry, unchanged options and an unsimulated base', () => {
  const {ctl,base,factory} = setup();
  expect(ctl.run({plan:null,note:'Draw a plan'},'D')).toBeNull();
  expect(ctl.run({plan,note:'Keep existing'},'A')).toBeNull();
  base.model=null; base.state.phase='running';
  expect(ctl.run(preview(),'B')).toBeNull();
  expect(factory).not.toHaveBeenCalled();
});
it('retries an error and disposes running workers on base changes', () => {
  const {ctl} = setup(), p=preview(), r=ctl.run(p,'B')!;
  r.set.state={...r.set.state,phase:'error',message:'Worker failed'};
  expect(studyRunLabel(r)).toContain('Run interrupted');
  const next=ctl.run(p,'B')!;
  expect(next).not.toBe(r);
  ctl.dispose();
  expect(next.set.cancel).toHaveBeenCalledOnce();
  expect(next.cancelled).toBe(true);
});
it('shows progress beside the drawing and labels cancelled or single-day evidence without invented confidence or zeros', () => {
  const {ctl} = setup(), p=preview(), r=ctl.run(p,'B')!;
  r.set.state.progress=.42;
  const props={controller:ctl,preview:p,name:'B',run:r,comparison:null,findingId:'held'};
  let html=renderToStaticMarkup(createElement(ComparisonControl,props));
  expect(html).toContain('42%'); expect(html).toContain('Stop comparison');
  expect(html).toContain('Comparison progress');
  r.set.quick={model:{} as DesignModel,findings:[],k:1}; ctl.cancel(r);
  const c={id:'held',status:'1 seed — direction only' as const,base:120,variant:60,delta:{n:1,mean:-60,ci:NaN}};
  const cmp={statuses:new Map([['held',c]]),added:[],variant:{problems:[]},n:1} as unknown as VariantComparison;
  html=renderToStaticMarkup(createElement(ComparisonControl,{...props,comparison:cmp}));
  expect(html).toContain('Partial evidence'); expect(html).toContain('Retry comparison');
  expect(measuredDelta(c)).toContain('one day, direction only'); expect(measuredDelta(c)).not.toContain('±');
  expect(measuredValue({...c,variant:null,status:'gone'})).toBe('Finding no longer flagged');
  expect(html).not.toContain('NaN');
});
it('retains every stage and a sticky direction-flip warning even without a mounted results screen', () => {
  const {ctl,notify}=setup(), r=ctl.run(preview(),'B')!;
  const compare=vi.spyOn(comparisonModule,'compareDiagnoses').mockImplementation((_b,v) => ({
    statuses:new Map([['held',{id:'held',status:'within noise',base:240,variant:120,delta:{mean:v.model.n<=3 ? -120 : 120,ci:5,n:v.model.n}}]]),
    added:[],variant:{problems:[]},n:v.model.n,
  } as unknown as VariantComparison));
  for(const k of [1,3,5]) { r.set.stageResults.set(k,{k,model:{n:k} as DesignModel,findings:[]}); notify[0](); }
  expect([...r.history.keys()]).toEqual([1,3,5]);
  expect(compare).toHaveBeenCalledTimes(3);
  expect(r.unstable.get('held')?.unstable).toBe(true);
  expect(r.unstable.get('held')?.between).toEqual([3,5]);
  const text=r.unstable.get('held')?.text; notify[0]();
  expect(r.unstable.get('held')?.text).toBe(text);
  expect(compare).toHaveBeenCalledTimes(3);
  ctl.dispose();
});
it('uses two worker lanes and omits unused map observers without losing progressive stages', () => {
  const {base}=setup();
  vi.spyOn(SeedSet.prototype,'run').mockImplementation(async function(this: SeedSet) {return this;});
  const ctl=new StudyComparisons(base), r=ctl.run(preview(),'B')!;
  expect(r.set.lanes).toBe(2); expect(r.set.metricsOnly).toBe(true);
  expect(r.set.quickLook).toBe(true); expect(r.set.stageKs).toEqual([1,3,5]);
  ctl.dispose();
});
it('defers history until matching baseline days exist and catches up offscreen when the base finishes', () => {
  const {ctl,base,notify,baseNotify}=setup();
  base.model=null; base.state.phase='running'; base.quick={k:1,model:{n:1} as DesignModel,findings:[]};
  const r=ctl.run(preview(),'B')!;
  vi.spyOn(comparisonModule,'compareDiagnoses').mockImplementation((b,v) => ({
    statuses:new Map([['held',{id:'held',status:'within noise',base:240,variant:120,delta:{mean:b.model.n<5 || v.model.n<5 ? -120 : 328,ci:5,n:Math.min(b.model.n,v.model.n)}}]]),
    added:[],variant:{problems:[]},n:v.model.n,
  } as unknown as VariantComparison));
  for(const k of [1,3,5]) r.set.stageResults.set(k,{k,model:{n:k} as DesignModel,findings:[]});
  notify[0]();
  expect([...r.history.keys()]).toEqual([1]);
  base.model={n:5} as DesignModel; base.state.phase='done'; baseNotify[0]();
  expect([...r.history.keys()]).toEqual([1,3,5]);
  expect(r.history.get(5)?.statuses.get('held')?.delta?.n).toBe(5);
  expect(r.unstable.get('held')?.between).toEqual([3,5]);
  ctl.dispose();
});
