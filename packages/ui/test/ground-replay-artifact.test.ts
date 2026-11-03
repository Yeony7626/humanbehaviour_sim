import {expect,it} from 'vitest';
import {readReplayArtifact,exportReplayArtifact} from '../src/export/replayArtifact';
import {readFileSync} from 'node:fs';
const raw=JSON.parse(readFileSync(new URL('../../../fixtures/ground-ramps/native-bend.json',import.meta.url),'utf8'));
const artifact=()=>({artifact_version:'1.0',replay_mode:'deterministic-worker',rawPlan:raw,config:{run:{seed:42}},record:{record_version:'1.1',run_id:'test',plan:{id:raw.id,hash:'h'},config:{hash:'c'},seed:42,build_hash:'build',engine:'V8'},events:[{kind:'ramp_traversal',link:'native-ramp',actor:0,from_level:'G0',to_level:'G1',t0:0,t1:6,length_m:7.041832492667082}],frame_stride:8,max_actors:1});
it('preserves ramp record version, native path and string-level events through replay artifact JSON',()=>{const value=artifact();expect(readReplayArtifact(exportReplayArtifact(value as any))).toEqual(value);});
it('refuses unsupported record versions, numeric ramp levels and frame layout changes',()=>{for(const edit of [(a:any)=>a.record.record_version='2.0',(a:any)=>a.events[0].from_level=0,(a:any)=>a.frame_stride=9]){const value=artifact();edit(value);expect(()=>readReplayArtifact(JSON.stringify(value))).toThrow();}});
