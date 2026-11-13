import {describe,it,expect} from 'vitest';
import {detectVectorDoors,cutOutlinedDoorGaps} from '../src/import/pdf/vectorDoors';
import type {VectorPath} from '../src/import/pdf/pdfVector';
import type {VectorWallResult} from '../src/import/pdf/vectorWalls';
const arc=(layer='DOOR'):VectorPath=>({id:'swing',layer,paint:'stroke',strokeWidth:1,strokeColor:[0,0,0],fillColor:[0,0,0],dash:[],subpaths:[{closed:false,points:Array.from({length:17},(_,i)=>[100+40*Math.cos(Math.PI+i*Math.PI/32),100+40*Math.sin(Math.PI+i*Math.PI/32)])}]});
const boundaries:VectorWallResult={walls:[{a:[10,100],b:[60,100],thicknessM:.12,sourceIds:[]},{a:[100,10],b:[100,100],thicknessM:.12,sourceIds:[]}],columns:[],windowBoundaries:[],notes:[]};
describe('door swing boundary support',()=>{
 it('recognises unlayered CAD door swings with the same physical wall support',()=>{
   const p=arc();delete p.layer;
   expect(detectVectorDoors([p],boundaries,.025)).toHaveLength(1);
   expect(detectVectorDoors([p],{...boundaries,walls:[]},.025)).toEqual([]);
 });
 it('accepts a supported hinge on a structural column face',()=>{
   const b:VectorWallResult={...boundaries,walls:boundaries.walls.slice(0,1),columns:[{points:[[98,98],[110,98],[110,110],[98,110]],sourceIds:['column']}]};
   expect(detectVectorDoors([arc()],b,.025)).toHaveLength(1);
 });
 it('cuts a supported doorway through a continuous outline face without cutting filled structural walls',()=>{
   const b:VectorWallResult={...boundaries,walls:[...boundaries.walls,{a:[10,100],b:[100,100],thicknessM:.12,sourceIds:['outline'],evidence:'outline'}]};
   const doors=detectVectorDoors([arc()],b,.025);expect(doors).toHaveLength(1);
   const cut=cutOutlinedDoorGaps(b,doors,.025);expect(cut.walls.find(w=>w.evidence==='outline')?.b).toEqual([60,100]);
   expect(cut.walls.filter(w=>w.evidence!=='outline')).toEqual(boundaries.walls);
 });
 it('closes the doorway at a T-junction without extending a solid wall through it',()=>{
   const d=detectVectorDoors([arc()],boundaries,.025);expect(d).toHaveLength(1);expect(d[0].a[0]).toBeCloseTo(100);expect(d[0].b).toEqual([60,100]);expect(boundaries.walls).toHaveLength(2);
 });
 it('does not treat chair arcs or unsupported door symbols as room boundaries',()=>{
   expect(detectVectorDoors([arc('Furniture')],boundaries,.025)).toEqual([]);
   expect(detectVectorDoors([arc()],{...boundaries,walls:[]},.025)).toEqual([]);
 });
 it('rejects a curved symbol that does not follow a circular door swing',()=>{
   const p=arc();p.subpaths[0].points[4][1]+=15;expect(detectVectorDoors([p],boundaries,.025)).toEqual([]);
 });
 it('supports a slightly elliptical CAD swing without requiring an exact circle',()=>{
   const p=arc();p.subpaths[0].points.forEach(v=>{v[1]=100+(v[1]-100)*.87;});
   expect(detectVectorDoors([p],boundaries,.025)).toHaveLength(1);
 });
 it('combines two swing leaves only when their tips meet and hinges have wall support',()=>{
   const a=arc(),b=arc();a.subpaths[0].points.forEach(v=>{v[0]=100+(100-v[0]);});
   b.subpaths[0].points.forEach(v=>{v[0]=180-(100-v[0]);});
   const walls:VectorWallResult={...boundaries,walls:[{a:[0,100],b:[100,100],thicknessM:.12,sourceIds:[]},{a:[180,100],b:[250,100],thicknessM:.12,sourceIds:[]}]};
   const found=detectVectorDoors([a,b],walls,.025);expect(found).toHaveLength(1);expect(distance(found[0].a,found[0].b)).toBeCloseTo(80);
 });
 it('combines a double door ending at a perpendicular wall without also adding its open leaf',()=>{
   const a=arc(),b=arc();a.subpaths[0].points.forEach(v=>{v[0]=100+(100-v[0]);});
   b.subpaths[0].points.forEach(v=>{v[0]=180-(100-v[0]);});
   const walls:VectorWallResult={...boundaries,walls:[{a:[0,100],b:[100,100],thicknessM:.12,sourceIds:[]},{a:[180,40],b:[180,160],thicknessM:.12,sourceIds:[]}]};
   const found=detectVectorDoors([a,b],walls,.025);expect(found).toHaveLength(1);expect(distance(found[0].a,found[0].b)).toBeCloseTo(80);
 });
 it('is invariant to scale, translation and reversed arc traversal, and deduplicates overpainting',()=>{
   const transform=(p:number[]):[number,number]=>[p[0]*2+37,p[1]*2-12];
   const p=arc();p.subpaths[0].points=p.subpaths[0].points.map(transform).reverse();
   const walls={...boundaries,walls:boundaries.walls.map(w=>({...w,a:transform(w.a),b:transform(w.b)}))};
   const found=detectVectorDoors([p,p],walls,.0125);expect(found).toHaveLength(1);expect(distance(found[0].a,transform([100,100]))).toBeLessThan(1e-8);expect(distance(found[0].b,transform([60,100]))).toBeLessThan(1e-8);
 });
 it('retains an independent single swing painted in the same path as a double door',()=>{
   const a=arc(),b=arc(),single=arc();
   a.subpaths[0].points.forEach(v=>{v[0]=200-v[0];});
   b.subpaths[0].points.forEach(v=>{v[0]+=80;});
   single.subpaths[0].points.forEach(v=>{v[1]+=200;});
   const walls:VectorWallResult={...boundaries,walls:[
     {a:[0,100],b:[100,100],thicknessM:.12,sourceIds:[]},
     {a:[180,40],b:[180,160],thicknessM:.12,sourceIds:[]},
     ...boundaries.walls.map(w=>({...w,a:[w.a[0],w.a[1]+200] as [number,number],b:[w.b[0],w.b[1]+200] as [number,number]})),
   ]};
   const found=detectVectorDoors([{...a,subpaths:[...a.subpaths,...b.subpaths,...single.subpaths]}],walls,.025);
   expect(found).toHaveLength(2);
   const widths=found.map(d=>distance(d.a,d.b)).sort((x,y)=>x-y);
   expect(widths[0]).toBeCloseTo(40);expect(widths[1]).toBeCloseTo(80);
 });
 it('withholds dashed and filled symbols, already-solid gaps, and doors missing the hinge support',()=>{
   expect(detectVectorDoors([{...arc(),dash:[2,2]}],boundaries,.025)).toEqual([]);
   expect(detectVectorDoors([{...arc(),paint:'fill'}],boundaries,.025)).toEqual([]);
   expect(detectVectorDoors([arc()],{...boundaries,walls:[{a:[10,100],b:[100,100],thicknessM:.12,sourceIds:[]}]},.025)).toEqual([]);
   expect(detectVectorDoors([arc()],{...boundaries,walls:boundaries.walls.slice(0,1)},.025)).toEqual([]);
 });
});
const distance=(a:number[],b:number[])=>Math.hypot(a[0]-b[0],a[1]-b[1]);
