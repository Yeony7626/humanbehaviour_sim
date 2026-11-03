import { expect,it } from 'vitest';
import { nativeRawPlan } from './native-fixture';
import { readNativeDraft,prepareNativeReview } from '../src/import/native/review';
import { publicStudyDefaults } from '../src/import/native/publicStudy';
import { addImportedScene,SCENES } from '../src/app/scenes';
import { publicStudyConfig } from '../src/import/native/publicStudy';
import { importPlanText } from '../src/import/importPlan';
import {registerImportedPlan} from '../src/import/registerPlan';

it('runs explicit cafe visits without inventing office or home occupants',()=>{
  const raw=nativeRawPlan();Object.assign(raw.rooms[0],{tag:'cafe-kitchen',access:'public',sourceUse:{kind:'public-cafe',label:'Public cafe',evidence:'Native cafe name'}});
  Object.assign(raw.targets[0],{type:'seat',assignment:'shared'});
  const out=prepareNativeReview(readNativeDraft(raw,'floor-1'),'cafe',[],publicStudyDefaults);
  expect(out.issues).toEqual([]);expect(out.population).toBeGreaterThan(0);
  const actors=out.opened!.runConfig!.population!.actors!;
  expect(actors).toHaveLength(out.population);
  expect(actors.every(a=>a.role==='visitor' && a.access==='public' && a.depart===true && a.trips===false && a.agenda[0].target==='target-native-guid')).toBe(true);
  expect(out.opened!.warnings.join(' ')).toContain('Scripted public visit study');
  expect(prepareNativeReview(readNativeDraft(raw,'floor-1'),'cafe').opened).toBeNull();
});

it('preserves explicit visit settings as a distinct imported scene',()=>{
  const config={run:{seed:1,duration_s:7200},population:{actors:[{arrive_s:0,agenda:[{target:'t',dwell_s:600}]}]}};
  const id=addImportedScene('public-test-hash','Cafe',{},false,config,'public visit study');
  expect(SCENES.find(s=>s.id===id)!.config).toMatchObject(config);
  expect(SCENES.find(s=>s.id===id)!.name).toContain('public visit study');
  expect(id).not.toBe(addImportedScene('public-test-hash','Cafe',{},false));
});

it('carries a reviewed visit study through the actual import registration used by the landing page',async()=>{
  const raw=nativeRawPlan();Object.assign(raw.rooms[0],{tag:'retail',access:'public'});Object.assign(raw.targets[0],{type:'counter',assignment:'shared'});
  const opened=prepareNativeReview(readNativeDraft(raw,'floor-1'),'shop',[],publicStudyDefaults).opened!;
  const id=await registerImportedPlan(opened),scene=SCENES.find(s=>s.id===id)!;
  expect(scene.config.population?.actors?.length).toBeGreaterThan(0);expect(scene.config).toEqual(opened.runConfig);
  expect(scene.name).toContain('public visit study');
});

it('does not fabricate an entrance or a public destination in a kitchen',()=>{
  const raw=nativeRawPlan();raw.rooms[0].tag='cafe-kitchen';
  Object.assign(raw.rooms[0],{sourceUse:{kind:'cafe-kitchen',label:'Kitchen',evidence:'Native name'}});
  const out=prepareNativeReview(readNativeDraft(raw,'floor-1'),'kitchen',[],publicStudyDefaults);
  expect(out.opened).toBeNull();
  expect(out.issues.join(' ')).toContain('public café or retail');
});

it('respects a user correction that changes the source cafe into storage',()=>{
  const raw=nativeRawPlan();Object.assign(raw.rooms[0],{tag:'storage',access:'public',sourceUse:{kind:'public-cafe',label:'Cafe',evidence:'Original source name'}});
  const out=prepareNativeReview(readNativeDraft(raw,'floor-1'),'corrected storage',[],publicStudyDefaults);
  expect(out.opened).toBeNull();expect(out.issues.join(' ')).toContain('public café or retail');
});

it('rejects a graph connection that passes through a physically blocked shaft',()=>{
  const raw:any=nativeRawPlan();raw.obstacles=[];raw.targets=[];
  raw.rooms=[{id:'entry',level:'floor-1',tag:'lobby',access:'public',polygon:[[0,0],[3,0],[3,6],[0,6]]},{id:'shaft',level:'floor-1',tag:'other',access:'public',polygon:[[3,0],[6,0],[6,6],[3,6]]},{id:'cafe',level:'floor-1',tag:'cafe-kitchen',access:'public',capacity:2,polygon:[[6,0],[10,0],[10,6],[6,6]]}];
  raw.doors=[{id:'street',level:'floor-1',segment:[[0,2],[0,3]]},{id:'a',level:'floor-1',segment:[[3,2],[3,3]]},{id:'b',level:'floor-1',segment:[[6,2],[6,3]]}];
  raw.entrances=[{id:'street-arrival',level:'floor-1',door:'street',kind:'street',arrival_share:1}];
  raw.obstacles=[{id:'shaft-block',level:'floor-1',walk:'blocks',polygon:raw.rooms[1].polygon}];
  const imported=importPlanText(JSON.stringify(raw));expect(imported.ok).toBe(true);if(!imported.ok)return;
  expect(()=>publicStudyConfig(imported.plan,['cafe'],publicStudyDefaults)).toThrow(/reach|blocked/);
});
