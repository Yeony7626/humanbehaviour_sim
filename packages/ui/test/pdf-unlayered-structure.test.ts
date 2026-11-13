import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {pointInPolygon} from '@behavior-sim/sim-core';
import {detectVectorWalls} from '../src/import/pdf/vectorWalls';
import {detectVectorDoors} from '../src/import/pdf/vectorDoors';
import {detectVectorPlan,reviewVectorRoomLabels} from '../src/import/pdf/vectorPlan';
import type {VectorPath} from '../src/import/pdf/pdfVector';
import {assignRoomLabels} from '../src/import/pdf/roomLabels';

const stroke=(id:string,x:number,width=.5):VectorPath=>({id,paint:'stroke',subpaths:[{closed:false,points:[[x,0],[x,150]]}],strokeWidth:width,strokeColor:[0,0,0],fillColor:[0,0,0],dash:[]});
const anchor:VectorPath={...stroke('anchor',0),paint:'fill',subpaths:[{closed:true,points:[[-30,-5],[30,-5],[30,0],[-30,0]]}]};
describe('flattened architectural structure',()=>{
  it('requires material evidence for broad unlayered pairs beside a wall',()=>{
    const pair=[stroke('broad-a',0),stroke('broad-b',25)];
    const hatch=Array.from({length:4},(_,i):VectorPath=>({...stroke(`hatch-${i}`,0),subpaths:[{closed:false,points:[[2,20+i*12],[9,26+i*12]]}]}));
    expect(detectVectorWalls([anchor,...pair],{metresPerPixel:.02}).walls.some(w=>w.sourceIds.includes('broad-a'))).toBe(false);
    expect(detectVectorWalls([anchor,...pair,...hatch],{metresPerPixel:.02}).walls.some(w=>w.sourceIds.includes('broad-a'))).toBe(true);
  });
  it('recognizes an isolated pane only with matching frame faces',()=>{
    const pane:VectorPath={...stroke('pane',0),subpaths:[{closed:true,points:[[103.5,0],[104.5,0],[104.5,50],[103.5,50]]}]};
    const faces=[100,108].map((x,i):VectorPath=>({...stroke(`frame-${i}`,x),subpaths:[{closed:false,points:[[x,-1],[x,51]]}]}));
    expect(detectVectorWalls([pane,...faces],{metresPerPixel:.02}).windowBoundaries).toHaveLength(1);
    expect(detectVectorWalls([pane,faces[0]],{metresPerPixel:.02}).windowBoundaries).toHaveLength(0);
  });
  it('recognizes split frame cycles but never completes an open set of strokes',()=>{
    const ring:[number,number][]=[[0,0],[6,0],[6,6],[8,6],[8,20],[6,20],[6,26],[0,26],[0,24],[2,24],[2,18],[4,18],[4,8],[2,8],[2,2],[0,2]];
    const edges=ring.map((p,i):VectorPath=>({...stroke(`edge-${i}`,0),subpaths:[{closed:false,points:[p,ring[(i+1)%ring.length]]}]}));
    const result=detectVectorWalls(edges,{metresPerPixel:.01});
    expect(result.jambs?.some(j=>j.sourceIds.length===ring.length)).toBe(true);
    expect(detectVectorWalls(edges.slice(1),{metresPerPixel:.01}).jambs).toEqual([]);
  });
  it('keeps complete multiline room names and excludes level annotations',()=>{
    const room={points:[[0,0],[100,0],[100,100],[0,100]] as [number,number][]};
    const labels=(words:string[])=>words.map((text,i)=>({text,x:30,y:20+i*8,width:40,height:6,source:'pdf' as const}));
    expect(assignRoomLabels([room],labels(['FOODSERVICE','KITCHEN']))[0].name).toBe('FOODSERVICE KITCHEN');
    expect(assignRoomLabels([room],labels(['150 SEAT TIERED','CLASSROOM']))[0].name).toBe('150 SEAT TIERED CLASSROOM');
    expect(assignRoomLabels([room],labels(['GRAD','ENROLLMENT/','BOOKABLE','STUDY']))[0].name).toBe('GRAD ENROLLMENT/ BOOKABLE STUDY');
    expect(assignRoomLabels([room],labels(['83460 ASL']))[0].name).toBeUndefined();
    expect(assignRoomLabels([room],[{text:'ATRIUM - L1',x:15,y:20,width:30,height:6,source:'pdf'},
      {text:'399.66 m²',x:15,y:36,width:30,height:6,source:'pdf'},
      {text:'CORRIDOR',x:60,y:70,width:30,height:6,source:'pdf'},
      {text:'33.30 m²',x:60,y:86,width:30,height:6,source:'pdf'}])[0].name).toBe('ATRIUM - L1');
  });
  it('recognizes a shortened circular double-door swing only with physical jamb support',()=>{
    const arc=(cy:number,from:number,to:number,id:string):VectorPath=>({...stroke(id,0),subpaths:[{closed:false,points:Array.from({length:13},(_,i)=>{const angle=from+(to-from)*i/12;return[100+40*Math.cos(angle),cy+40*Math.sin(angle)] as [number,number];})}]});
    const paths=[arc(100,.25,Math.PI/2,'a'),arc(180,-Math.PI/2,-.25,'b')];
    const walls=[{a:[100,0] as [number,number],b:[100,100] as [number,number],thicknessM:.15,sourceIds:['jamb-a']},{a:[100,180] as [number,number],b:[100,250] as [number,number],thicknessM:.15,sourceIds:['jamb-b']}];
    const found=detectVectorDoors(paths,{walls,columns:[],windowBoundaries:[],notes:[]},.025);
    expect(found).toHaveLength(1);
    expect(Math.hypot(found[0].a[0]-found[0].b[0],found[0].a[1]-found[0].b[1])*.025).toBeCloseTo(2);
    expect(detectVectorDoors(paths,{walls:[],columns:[],windowBoundaries:[],notes:[]},.025)).toEqual([]);
  });
  it('recognizes unlayered paired faces connected to confirmed structure without promoting isolated furniture',()=>{
    const pair=[stroke('face-a',0),stroke('face-b',7.5)];
    const isolated=[stroke('furniture-a',200),stroke('furniture-b',207.5)];
    const found=detectVectorWalls([anchor,...pair,...isolated],{metresPerPixel:.02});
    expect(found.walls.some(w=>w.sourceIds.includes('face-a')&&w.sourceIds.includes('face-b'))).toBe(true);
    expect(found.walls.some(w=>w.sourceIds.some(id=>id.startsWith('furniture')))).toBe(false);
    expect(detectVectorWalls(pair,{metresPerPixel:.02}).walls).toEqual([]);
  });
  it('recovers separately enclosed Level 1 spaces from the actual South sheet, without seating becoming rooms',()=>{
    const data=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/pdf-south-level1.json.gz',import.meta.url))).toString());
    const result=detectVectorPlan(data.vectors.paths,{crop:{x:0,y:106.2,width:1693.8,height:808.2},metresPerPixel:.0635});
    // Source drawing: kitchen, neutral WC, west vestibule, classroom and residential lobby are distinct enclosures.
    const points:[[number,number],string][]=[[[444,565],'kitchen'],[[477,488],'neutral WC'],[[240,385],'west vestibule'],[[1088,470],'classroom'],[[1335,430],'SSHS lobby']];
    const containing=points.map(([point,name])=>{const rooms=result.rooms.filter(r=>pointInPolygon(point,r.points));expect(rooms,`${name}: one enclosure`).toHaveLength(1);return rooms[0];});
    expect(new Set(containing).size).toBe(points.length);
    const reviewed=reviewVectorRoomLabels(result,data.texts);
    expect(reviewed.rooms.length).toBeGreaterThanOrEqual(12);
    expect(result.rooms.length).toBeLessThan(60); // 150 lecture seats and the atrium's chairs are not separate rooms.
    expect(result.doors.length).toBeGreaterThan(15);
    const enclosed:[number,number,string,number][]=[[444,565,'kitchen',53],[477,488,'neutral WC',42.03],[240,385,'west vestibule',15.34],[1088,470,'classroom',333.54],[1335,430,'SSHS lobby',105.49],[910,420,'enrollment study',39.39],[900,598,'gowning study',27.4],[1355,687,'BOH waste',28.64],[1385,640,'FOH waste',20.77],[1219,573,'custodial',26.77],[1294,637,'laundry',20.22]];
    const checked=enclosed.map(([x,y,name,area])=>{
      const rooms=result.rooms.filter(r=>pointInPolygon([x,y],r.points));
      expect(rooms,`${name}: one enclosed room`).toHaveLength(1);
      expect(rooms[0].areaM2,`${name}: source area, allowing wall-centre outlines`).toBeGreaterThan(area*.75);
      expect(rooms[0].areaM2,`${name}: no adjoining rooms merged`).toBeLessThan(area*1.25);
      return rooms[0];
    });
    expect(new Set(checked).size).toBe(enclosed.length);
    const lobby=result.rooms.find(r=>pointInPolygon([1335,430],r.points))!;
    expect(pointInPolygon([1320,500],lobby.points),'upper lift shaft is not lobby floor').toBe(false);
    expect(pointInPolygon([1320,552],lobby.points),'lower lift shaft is not lobby floor').toBe(false);
    expect(result.doors.filter(d=>d.sourceIds.includes('pdf-path-12126')),'one swing has one opening direction').toHaveLength(1);
  });
});
