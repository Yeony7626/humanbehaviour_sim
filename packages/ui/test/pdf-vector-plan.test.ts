import {describe,it,expect} from 'vitest';
import {sharedDoorThresholds,reviewVectorRoomLabels} from '../src/import/pdf/vectorPlan';
import type {Point} from '../src/import/pdf/pdfDraft';
const rooms:{points:Point[]}[]=[{points:[[0,0],[100,0],[100,100],[0,100]]},{points:[[100,0],[200,0],[200,100],[100,100]]}];
describe('reviewable internal door suggestions',()=>{
 it('keeps unnamed enclosures unresolved on a labelled plan instead of silently classifying a shaft as a room',()=>{
   const result={rooms:rooms.map(r=>({...r,areaM2:6.25})),walls:[],notes:[]};
   const found=reviewVectorRoomLabels(result,[{x:20,y:20,width:30,height:10,text:'Office',source:'pdf'}]);
   expect(found.rooms).toHaveLength(1);expect(found.unresolvedEnclosures).toHaveLength(1);expect(found.notes.join(' ')).toMatch(/unresolved/);
   expect(reviewVectorRoomLabels(result,[]).rooms).toHaveLength(2);
 });
 it('projects door evidence onto the actual shared room boundary',()=>{
   const result=sharedDoorThresholds([{a:[96,30],b:[96,70],sourceIds:['swing']}],rooms,.025);
   expect(result).toHaveLength(1);expect(result[0][0][0]).toBe(100);expect(result[0][1][0]).toBe(100);
   expect(result[0][0][1]).toBeCloseTo(30.2);expect(result[0][1][1]).toBeCloseTo(69.8);
 });
 it('does not invent exterior entrances or doors between separated rooms',()=>{
   expect(sharedDoorThresholds([{a:[0,30],b:[0,70],sourceIds:[]}],rooms,.025)).toEqual([]);
   expect(sharedDoorThresholds([{a:[96,30],b:[96,70],sourceIds:[]}],[rooms[0]],.025)).toEqual([]);
 });
 it('does not accept distant or undersized threshold evidence',()=>{
   expect(sharedDoorThresholds([{a:[70,30],b:[70,70],sourceIds:[]}],rooms,.025)).toEqual([]);
   expect(sharedDoorThresholds([{a:[100,30],b:[100,40],sourceIds:[]}],rooms,.025)).toEqual([]);
 });
});
