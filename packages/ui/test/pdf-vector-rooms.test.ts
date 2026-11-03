import { describe,expect,it } from 'vitest';
import { reconstructVectorRooms } from '../src/import/pdf/vectorRooms';
import type { VectorWallResult } from '../src/import/pdf/vectorWalls';
import type { Point } from '../src/import/pdf/pdfDraft';
const rectangle: [Point,Point][]=[[[10,10],[210,10]],[[210,10],[210,210]],[[210,210],[10,210]],[[10,210],[10,10]]];
const boundaries=(extra:[Point,Point][]=[]):VectorWallResult=>({walls:[...rectangle,...extra].map(([a,b])=>({a,b,thicknessM:.1,sourceIds:[]})),columns:[],windowBoundaries:[],notes:[]});
const options={crop:{x:0,y:0,width:230,height:230},metresPerPixel:.025};
describe('rooms from classified vector boundaries',()=>{
  it('keeps an open labelled suite as one enclosure',()=>{
    const result=reconstructVectorRooms(boundaries([[[90,10],[90,90]],[[90,150],[90,210]]]),options);
    expect(result.rooms).toHaveLength(1);expect(result.rooms[0].areaM2).toBeCloseTo(25,0);
  });
  it('closes only the configured door-sized gap and exposes that inference',()=>{
    const lines=boundaries([[[90,10],[90,90]],[[90,126],[90,210]]]);
    expect(reconstructVectorRooms(lines,{...options,doorGapM:0}).rooms).toHaveLength(1);
    const result=reconstructVectorRooms(lines,{...options,doorGapM:1.2});
    expect(result.rooms).toHaveLength(2);expect(result.notes.join(' ')).toMatch(/Gaps up to/);
  });
  it('leaves a narrow open passage connected when no door evidence exists',()=>{
    const lines=boundaries([[[90,10],[90,90]],[[90,126],[90,210]]]);
    expect(reconstructVectorRooms(lines,options).rooms).toHaveLength(1);
    expect(reconstructVectorRooms(lines,{...options,doors:[{a:[90,90],b:[90,126],sourceIds:['swing']}]}).rooms).toHaveLength(2);
  });
  it('retains original page coordinates and supports separate glazing boundaries',()=>{
    const b=boundaries();b.windowBoundaries=[b.walls.pop()!];
    const result=reconstructVectorRooms(b,{...options,crop:{x:5,y:5,width:220,height:220}});
    expect(result.rooms).toHaveLength(1);expect(Math.min(...result.rooms[0].points.map(p=>p[0]))).toBeCloseTo(10,0);
  });
});
