import {canonicalJson,loadPlan,type RunRecord,type EventRecord,type PartialRunConfig} from '@behavior-sim/sim-core';
import type {RunSession} from '../app/session';
export interface ReplayArtifact {
 artifact_version:'1.0';replay_mode:'deterministic-worker';rawPlan:unknown;config:PartialRunConfig;record:RunRecord;events:EventRecord[];frame_stride:number;max_actors:number;
}
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const fail=(message:string):never=>{throw new Error('Replay artifact: '+message);};
/** The legacy record export remains separate. This artifact also retains the evidence needed for continuous native Z. */
export function readReplayArtifact(text:string):ReplayArtifact {
 if(text.length>100_000_000)return fail('file exceeds the 100 MB replay review limit.');
 const value:unknown=JSON.parse(text);
 if(!object(value)||value.artifact_version!=='1.0'||value.replay_mode!=='deterministic-worker'||!object(value.record)||!['1.0','1.1'].includes(String(value.record.record_version))||typeof value.record.run_id!=='string'||typeof value.record.build_hash!=='string'||!object(value.config)||!object(value.rawPlan)||!Array.isArray(value.events)||value.events.length>1_000_000)return fail('unsupported format or record version.');
 if(!Number.isInteger(value.max_actors)||Number(value.max_actors)<0||Number(value.max_actors)>100000||value.frame_stride!==2+6*Number(value.max_actors))return fail('frames must retain the six-float actor layout.');
 const loaded=loadPlan(value.rawPlan);if(Array.isArray(loaded))return fail('stored plan no longer satisfies its geometry contract: '+loaded.map(e=>e.code).join(', '));
 const ramps=loaded.vertical_links.filter(link=>(link.type as string)==='ramp');
 if(ramps.length&&value.record.record_version!=='1.1')return fail('a ramp plan requires record version 1.1.');
 for(const event of value.events){
  if(!object(event)||typeof event.kind!=='string')return fail('invalid event row.');
  if(event.kind==='ramp_traversal'){
   const link=ramps.find(l=>l.id===event.link);
   if(!link||typeof event.from_level!=='string'||typeof event.to_level!=='string'||event.from_level===event.to_level||!link.stops.some(s=>s.level===event.from_level)||!link.stops.some(s=>s.level===event.to_level)||!Number.isInteger(event.actor)||Number(event.actor)<0||Number(event.actor)>=Number(value.max_actors)||!Number.isFinite(event.t0)||!Number.isFinite(event.t1)||Number(event.t1)<=Number(event.t0)||!Number.isFinite(event.length_m)||Number(event.length_m)<=0)return fail('invalid ramp traversal; native level IDs and geometry must be retained.');
  }
 }
 return structuredClone(value) as unknown as ReplayArtifact;
}
export const exportReplayArtifact=(artifact:ReplayArtifact):string=>JSON.stringify(artifact,null,2);
export function captureReplayArtifact(session:RunSession):ReplayArtifact {
 if(!session.record||session.state.phase!=='done')return fail('finish the run before exporting replay evidence.');
 return readReplayArtifact(exportReplayArtifact({artifact_version:'1.0',replay_mode:'deterministic-worker',rawPlan:session.rawPlan,config:session.config,record:session.record,events:session.events,frame_stride:session.ready.frame_stride,max_actors:session.ready.max_actors}));
}
const req=<T>(request:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
async function open(){const request=indexedDB.open('behavior-sim-replay-evidence',1);request.onupgradeneeded=()=>request.result.createObjectStore('replays',{keyPath:'record.run_id'});return req(request);}
export async function saveReplayArtifact(artifact:ReplayArtifact):Promise<void>{const db=await open();try{const transaction=db.transaction('replays','readwrite');const done=new Promise<void>((resolve,reject)=>{transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);});transaction.objectStore('replays').put(artifact);await done;}finally{db.close();}}
export async function getReplayArtifact(id:string):Promise<ReplayArtifact|undefined>{const db=await open();try{const value=await req(db.transaction('replays','readonly').objectStore('replays').get(id));return value===undefined?undefined:readReplayArtifact(JSON.stringify(value));}finally{db.close();}}
/** Reuse worker seek/replay rather than inventing another frame reader. Refuse a different build or changed evidence. */
export async function restoreReplayArtifact(artifact:ReplayArtifact,currentBuild:string):Promise<RunSession>{
 const saved=readReplayArtifact(exportReplayArtifact(artifact));
 if(saved.record.build_hash!==currentBuild)return fail('build mismatch; restore requires the exact archived build.');
 const {browserSession}=await import('../app/session');
 const session=browserSession(saved.record.run_id,{build_hash:currentBuild,engine:saved.record.engine});
 session.persistReplayEvidence=false;
 try{const record=await session.run(saved.rawPlan,saved.config);
  if(record.plan.hash!==saved.record.plan.hash||record.config.hash!==saved.record.config.hash||record.build_hash!==saved.record.build_hash||record.record_version!==saved.record.record_version||session.ready.frame_stride!==saved.frame_stride||canonicalJson(session.events)!==canonicalJson(saved.events))return fail('regenerated record or events differ; replay evidence was not accepted.');
  session.record=structuredClone(saved.record);session.events=structuredClone(saved.events);return session;
 }catch(error){session.dispose();throw error;}
}
