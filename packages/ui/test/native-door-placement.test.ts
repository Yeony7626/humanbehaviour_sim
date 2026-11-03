import { expect,it } from 'vitest';
import { polygonArea } from '@behavior-sim/sim-core';
import { nativeRawPlan } from './native-fixture';
import { readNativeDraft,checkDoorEdit } from '../src/import/native/review';
import { proposeNativeDoor } from '../src/import/native/doorPlacement';

function floor(gap=.3) {
  const raw=nativeRawPlan() as any;raw.doors=[];raw.entrances=[];raw.targets=[];raw.obstacles=[];
  raw.rooms=[{id:'left',level:'floor-1',polygon:[[0,0],[4,0],[4,5],[0,5]],tag:'other'}, {id:'right',level:'floor-1',polygon:[[4+gap,0],[8,0],[8,5],[4+gap,5]],tag:'other'}];
  return readNativeDraft(raw,'floor-1');
}
const door={id:'web-door',level:'floor-1',kind:'door' as const,rooms:['left','right'] as [string,string],segment:[[0,0],[0,0]] as [[number,number],[number,number]]};

it('previews a single-click door through opposing wall faces without changing the original',()=>{
  const draft=floor(),before=structuredClone(draft);
  const proposal=proposeNativeDoor(draft,door,[4.15,2.5],.9);
  expect(draft).toEqual(before);expect(proposal.gapM).toBeCloseTo(.3);
  expect(()=>checkDoorEdit(proposal.draft,proposal.door)).not.toThrow();
  expect(proposal.door.segment[0][0]).toBeCloseTo(4.15);
  expect(proposal.door.segment[1][0]).toBeCloseTo(4.15);
  expect(polygonArea(proposal.draft.rooms[0].polygon)-polygonArea(draft.rooms[0].polygon)).toBeCloseTo(.135,5);
});
it('also handles clockwise imported outlines and an existing shared edge',()=>{
  const draft=floor(0);draft.rooms.forEach(room=>room.polygon.reverse());
  const proposal=proposeNativeDoor(draft,door,[4,2],.9);
  expect(proposal.gapM).toBe(0);expect(()=>checkDoorEdit(proposal.draft,proposal.door)).not.toThrow();
});
it('rejects unrelated rooms across a wide gap and keeps the draft intact',()=>{
  const draft=floor(1.2),before=structuredClone(draft);
  expect(()=>proposeNativeDoor(draft,door,[4.6,2.5],.9)).toThrow(/opposing|gap/i);expect(draft).toEqual(before);
});
it('rejects third-room or blocking-object overlap in the proposed passage',()=>{
  const draft=floor();draft.obstacles.push({id:'block',level:'floor-1',polygon:[[4.05,2],[4.25,2],[4.25,3],[4.05,3]],walk:'blocks'});
  expect(()=>proposeNativeDoor(draft,door,[4.15,2.5],.9)).toThrow(/block/i);
  draft.obstacles=[];draft.rooms.push({id:'third',level:'floor-1',polygon:[[4,1],[4.3,1],[4.3,4],[4,4]],tag:'other'});
  expect(()=>proposeNativeDoor(draft,door,[4.15,2.5],.9)).toThrow(/another room/i);
});
it('does not create duplicate doors at the same location',()=>{
  const first=proposeNativeDoor(floor(),door,[4.15,2.5],.9);
  expect(()=>proposeNativeDoor(first.draft,{...door,id:'second'},[4.15,2.5],.9)).toThrow(/existing opening/i);
  expect(()=>proposeNativeDoor(first.draft,{...door,id:'partial'},[4.15,2.95],.9)).toThrow(/existing opening/i);
});
it('rejects a blocking segment and unreadable native structure',()=>{
  const draft=floor();draft.obstacles=[{id:'wall-line',level:'floor-1',segment:[[4.15,1],[4.15,4]],walk:'blocks'}];
  expect(()=>proposeNativeDoor(draft,door,[4.15,2.5],.9)).toThrow(/blocking segment/i);
  draft.obstacles=[];draft.native_source={unreadableStructuralBounds:[[4,1,4.3,4]]};
  expect(()=>proposeNativeDoor(draft,door,[4.15,2.5],.9)).toThrow(/unreadable structural/i);
});
it('aligns a door along rotated wall faces',()=>{
  const draft=floor();const angle=.41;
  const rotate=([x,y]:[number,number]):[number,number]=>[x*Math.cos(angle)-y*Math.sin(angle),x*Math.sin(angle)+y*Math.cos(angle)];
  draft.rooms.forEach(room=>room.polygon=room.polygon.map(rotate));
  const result=proposeNativeDoor(draft,door,rotate([4.15,2.5]),.9);
  expect(result.gapM).toBeCloseTo(.3);expect(()=>checkDoorEdit(result.draft,result.door)).not.toThrow();
});
it('treats collinear export vertices as one continuous wall face',()=>{
  const draft=floor();draft.rooms[0].polygon=[[0,0],[4,0],...Array.from({length:10},(_,i)=>[4,(i+1)/2] as [number,number]),[0,5]];
  const result=proposeNativeDoor(draft,door,[4.15,2.5],.9);
  expect((result.door.segment[0][1]+result.door.segment[1][1])/2).toBeCloseTo(2.5);
});
