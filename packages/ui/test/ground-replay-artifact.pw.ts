import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const HERE=import.meta.url;
const fixture=(name:string)=>JSON.parse(readFileSync(new URL('../../../fixtures/ground-ramps/'+name+'.json',HERE),'utf8'));
for(const name of ['native-bend','legacy-control'])test(name+' persists, exports and restores actual browser worker replay without losing ramp identity',async({page})=>{
 await page.goto('/test/ground-replay-harness.html');await page.waitForFunction(()=>(window as any).__replayHarnessReady===true);
 const raw=fixture(name);
 const result=await page.evaluate(async({raw,name})=>{
  const path='/src/export/replayArtifact.ts',sessionPath='/src/app/session.ts';
  const api=await import(path),{browserSession}=await import(sessionPath);
  const config={run:{seed:42,dt_s:.05,duration_s:35,walk_cell_m:.25,record_every_steps:1,snapshot_every_s:.05,snapshot_offset_s:0},population:{actors:[{arrive_s:0,entrance:raw.entrances[0].id,trips:false,role:'occupant',agenda:[{level:raw.levels[1].id,point:[4,5],dwell_s:1},{level:raw.levels[0].id,point:[1,1],dwell_s:100}],depart:false}]}};
  const session=browserSession('browser-'+name,{build_hash:'browser-replay-proof',engine:'V8'});await session.run(raw,config);
  const artifact=api.captureReplayArtifact(session);await api.saveReplayArtifact(artifact);
  (window as any).__replayExport=api.exportReplayArtifact(artifact);
  const ramps=session.events.filter((e:any)=>e.kind==='ramp_traversal');
  const t=ramps.length?(ramps[0].t0+ramps[0].t1)/2:1;
  await session.replay.seek(t);const frame=Array.from(session.replay.frame());
  const out={version:artifact.record.record_version,events:artifact.events,path:artifact.rawPlan.vertical_links[0]?.ramp?.path,stride:session.replay.info().frame_stride,state:frame[7],exportText:(window as any).__replayExport,t,frame};session.dispose();return out;
 },{raw,name});
 expect(result.version).toBe(name==='native-bend'?'1.1':'1.0');expect((result.stride-2)%6).toBe(0);expect(result.stride).toBeGreaterThanOrEqual(8);
 if(name==='native-bend'){expect(result.state).toBe(8);expect(result.events.some((e:any)=>e.kind==='ramp_traversal'&&typeof e.from_level==='string'&&typeof e.to_level==='string')).toBe(true);expect(result.path).toEqual(raw.vertical_links[0].ramp.path);}
 const downloadPromise=page.waitForEvent('download');await page.evaluate(async()=>{const p='/src/export/download.ts';const {downloadText}=await import(p);downloadText('replay.json',(window as any).__replayExport,'application/json');});const download=await downloadPromise;const file=await download.path();expect(file).not.toBeNull();expect(readFileSync(file!,'utf8')).toBe(result.exportText);
 await page.reload();await page.waitForFunction(()=>(window as any).__replayHarnessReady===true);
 const restored=await page.evaluate(async({name,t})=>{const p='/src/export/replayArtifact.ts';const api=await import(p);const saved=await api.getReplayArtifact('browser-'+name);const parsed=api.readReplayArtifact(api.exportReplayArtifact(saved));const session=await api.restoreReplayArtifact(parsed,'browser-replay-proof');await session.replay.seek(t);const out={record:session.record.record_version,events:session.events,frame:Array.from(session.replay.frame()),path:session.rawPlan.vertical_links[0]?.ramp?.path};session.dispose();let mismatch='';try{await api.restoreReplayArtifact(parsed,'wrong-build');}catch(e){mismatch=String(e);}let changedEvents='';if(parsed.events.some((e:any)=>e.kind==='ramp_traversal')){const changed=structuredClone(parsed);changed.events.find((e:any)=>e.kind==='ramp_traversal').t0+=.05;try{await api.restoreReplayArtifact(changed,'browser-replay-proof');}catch(e){changedEvents=String(e);}}const retained=await api.getReplayArtifact('browser-'+name);return {...out,mismatch,changedEvents,retainedEvents:retained.events};},{name,t:result.t});
 expect(restored.record).toBe(result.version);expect(restored.events).toEqual(result.events);expect(restored.frame).toEqual(result.frame);expect(restored.path).toEqual(result.path);expect(restored.mismatch).toContain('build');expect(restored.retainedEvents).toEqual(result.events);if(name==='native-bend')expect(restored.changedEvents).toContain('events differ');
});
