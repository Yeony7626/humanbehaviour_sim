import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadPlan, type Plan } from '@behavior-sim/sim-core';
import { WhatIfCtl } from '../src/whatif/run';
import { Tier2Panel } from '../src/whatif/planTools';
import { SeedSet } from '../src/app/design/seedSet';
import { GazeRun } from '../src/gaze/store';
import { jobs } from '../src/app/jobs';

const raw = JSON.parse(readFileSync(new URL('../../../fixtures/layout/rooms.json', import.meta.url), 'utf8'));
const plan = loadPlan(raw) as Plan, config = {run:{seed:7,duration_s:60}};
const context = {seeds:[7,9,11],quick_seed:7};
let ctl: WhatIfCtl;
beforeEach(() => {
  vi.spyOn(SeedSet.prototype,'run').mockImplementation(async function(this: SeedSet){this.state.phase='running';return this;});
  ctl = new WhatIfCtl(plan,raw,config,{build_hash:'cancel-test'},new GazeRun(raw,config,{}));
  ctl.edit({op:'modify',kind:'room',id:'mtg',set:{tag:'amenity'}});
  expect(ctl.ev.cls?.sim_tier).toBe(2);
});
afterEach(() => {ctl.dispose();jobs.sample();jobs.remove('whatif-quick');jobs.remove('whatif-runset');vi.restoreAllMocks();});

it('job cancellation notifies the controller, marks both jobs cancelled and retries with a fresh set', () => {
  const first=ctl.runTier2(context)!;
  const listener=vi.fn();ctl.onChange(listener);
  jobs.cancel('whatif-runset');
  expect(listener).toHaveBeenCalled();
  expect(first.set.isCancelled).toBe(true);
  expect(jobs.jobs.filter(j=>j.kind==='whatif').map(j=>j.state)).toEqual(['cancelled','cancelled']);
  const next=ctl.runTier2(context)!;
  expect(next).not.toBe(first);
  expect(next.set.isCancelled).toBe(false);
  expect(jobs.jobs.filter(j=>j.kind==='whatif').map(j=>j.state)).toEqual(['running','running']);
});

it('controller cancellation preserves partial evidence and makes a nearby retry available', () => {
  const run=ctl.runTier2(context)!;
  const partial={k:1,model:{records:[]}} as unknown as NonNullable<SeedSet['quick']>;
  run.set.quick=partial;run.set.state.finished=1;
  const listener=vi.fn();ctl.onChange(listener);
  ctl.cancelTier2(run);
  expect(listener).toHaveBeenCalledOnce();
  expect(run.set.quick).toBe(partial);
  const html=renderToStaticMarkup(createElement(Tier2Panel,{ctl,baseSet:context}));
  expect(html).toContain('Comparison stopped');
  expect(html).toContain('Partial evidence');
  expect(html).toContain('Retry comparison');
  expect(html).not.toContain('Stop comparison');
});

it('reuses only the exact ordered seed context and cancels superseded workers', () => {
  const first=ctl.runTier2(context)!;
  expect(ctl.runTier2({...context,seeds:[7,9,11]})).toBe(first);
  const reordered=ctl.runTier2({...context,seeds:[7,11,9]})!;
  expect(reordered).not.toBe(first);expect(first.set.isCancelled).toBe(true);
  const differentQuick=ctl.runTier2({seeds:[7,11,9],quick_seed:11})!;
  expect(differentQuick).not.toBe(reordered);
  const shorter=ctl.runTier2({seeds:[7],quick_seed:7})!;
  expect(shorter).not.toBe(differentQuick);
  expect(jobs.jobs.some(j=>j.id==='whatif-runset')).toBe(false);
  expect(jobs.jobs.find(j=>j.id==='whatif-quick')?.state).toBe('running');
});

it('offers stop while running and retries error results', () => {
  const first=ctl.runTier2(context)!;
  expect(renderToStaticMarkup(createElement(Tier2Panel,{ctl,baseSet:context}))).toContain('Stop comparison');
  first.set.state.phase='error';
  expect(renderToStaticMarkup(createElement(Tier2Panel,{ctl,baseSet:context}))).toContain('Retry comparison');
  expect(ctl.runTier2(context)).not.toBe(first);
});
