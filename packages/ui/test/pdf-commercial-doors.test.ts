import {readFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {beforeAll,expect,it} from 'vitest';
import {pointInPolygon} from '@behavior-sim/sim-core';
import {detectVectorPlan,reviewVectorRoomLabels,sharedDoorThresholds} from '../src/import/pdf/vectorPlan';
import type {VectorPath} from '../src/import/pdf/pdfVector';
import type {TextBox} from '../src/import/pdf/pdfDocument';
import {suggestFloorAccess} from '../src/import/pdf/accessSuggestions';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/pdf-benchmark/commercial-tafe-source.json',import.meta.url),'utf8'));
const bytes=inflateSync(Buffer.from(fixture.payload.data,'base64'));
if(createHash('sha256').update(bytes).digest('hex')!==fixture.payload.sha256)throw Error('Source fixture digest mismatch');
const source=JSON.parse(bytes.toString()) as {paths:VectorPath[];texts:TextBox[]};
let detected:ReturnType<typeof detectVectorPlan>;
beforeAll(()=>{detected=detectVectorPlan(source.paths,fixture.options);});
it('finds both drawn stairs and proposes the lift arrival in the common area',()=>{
 const reviewed=reviewVectorRoomLabels(detected,source.texts);
 const rooms=reviewed.rooms.map((r,i)=>({...r,id:String(i),name:r.name??'',tag:r.tag??'other' as const,labelPoint:r.label?[r.label.x+r.label.width/2,r.label.y+r.label.height/2] as [number,number]:undefined}));
 const access=suggestFloorAccess(rooms,source.texts);
 expect(access.filter(a=>a.kind==='stair')).toHaveLength(2);
 expect(access.filter(a=>a.kind==='elevator')).toHaveLength(1);
 for(const a of access)expect(pointInPolygon(a.point,rooms.find(r=>r.id===a.roomId)!.points)).toBe(true);
 expect(rooms.find(r=>r.id===access.find(a=>a.kind==='elevator')!.roomId)?.name).toBe('COMMON AREA');
});
it('separates both user-marked lower offices and connects them through supported doorways',()=>{
 // Expectations are hand-read points on the source drawing; never detector inputs.
 const central=detected.rooms.findIndex(r=>pointInPolygon([420,510],r.points));
 const right=detected.rooms.findIndex(r=>pointInPolygon([560,510],r.points));
 const open=detected.rooms.findIndex(r=>pointInPolygon([490,510],r.points));
 expect([central,right,open].every(i=>i>=0)).toBe(true);
 expect(new Set([central,right,open]).size).toBe(3);
 const thresholds=sharedDoorThresholds(detected.doors,detected.rooms,fixture.options.metresPerPixel);
 for(const [x,y]of [[449,480],[527,484]])expect(thresholds.some(([a,b])=>Math.abs((a[0]+b[0])/2-x)<3&&Math.abs((a[1]+b[1])/2-y)<3)).toBe(true);
});
it('retains the labelled open area in the reviewed rooms so both doors can be imported',()=>{
 const reviewed=reviewVectorRoomLabels(detected,source.texts);
 const open=reviewed.rooms.find(r=>pointInPolygon([490,510],r.points));
 expect(open?.name).toBe('AREA');
 const thresholds=sharedDoorThresholds(detected.doors,reviewed.rooms,fixture.options.metresPerPixel);
 for(const [x,y]of [[449,480],[527,484]])expect(thresholds.some(([a,b])=>Math.abs((a[0]+b[0])/2-x)<3&&Math.abs((a[1]+b[1])/2-y)<3)).toBe(true);
});
it('recovers several distinct office outlines from a PDF with no CAD layer names',()=>{
 expect(source.paths.every(p=>!p.layer)).toBe(true);
 expect(reviewVectorRoomLabels(detected,source.texts).rooms.filter(r=>r.name==='OFFICE').length).toBeGreaterThanOrEqual(14);
});
it('reads the user-marked common-area double door as one horizontal opening',()=>{
 const near=detected.doors.filter(d=>[d.a,d.b].every(p=>p[0]>270&&p[0]<305&&p[1]>427&&p[1]<447));
 expect(near).toHaveLength(1);
 expect(Math.abs(near[0].a[1]-near[0].b[1])).toBeLessThan(1);
 expect(Math.abs(near[0].a[0]-near[0].b[0])*fixture.options.metresPerPixel).toBeGreaterThan(1.6);
 const common=detected.rooms.findIndex(r=>pointInPolygon([300,455],r.points));
 const open=detected.rooms.findIndex(r=>pointInPolygon([200,350],r.points));
 expect(common).toBeGreaterThanOrEqual(0);expect(common).not.toBe(open);
 const reviewed=reviewVectorRoomLabels(detected,source.texts);
 const thresholds=sharedDoorThresholds(detected.doors,reviewed.rooms,fixture.options.metresPerPixel);
 // Reconstructed shared edges register to wall axes within the importer’s 0.25 m tolerance.
 const opening=thresholds.filter(([a,b])=>Math.abs((a[1]+b[1])/2-near[0].a[1])*fixture.options.metresPerPixel<=.25&&Math.abs((a[0]+b[0])/2-287)<3);
 expect(opening).toHaveLength(1);
 expect(Math.abs(opening[0][1][0]-opening[0][0][0])*fixture.options.metresPerPixel).toBeGreaterThan(1.6);
});
