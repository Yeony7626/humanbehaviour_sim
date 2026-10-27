// Drawing-only source: the reviewed ARCH540 private-office plan trace, shared by plan and axonometric views.
// Both fixtures already share this registered frame. Tread counts are schematic; no stair rise is inferred.
import type { Plan, Pt } from '@behavior-sim/sim-core';
import registration from './coreRegistration.json';

const point = (x: number, y: number): Pt => [(x - 19.5) * 0.046679, (1311 - y) * 0.046679];
const rectangle = ([x0,y0,x1,y1]: number[]): Pt[] => [point(x0,y1),point(x1,y1),point(x1,y0),point(x0,y0)];
const flight = (box: number[], axis: 'x'|'y', steps: number) => ({ poly: rectangle(box), axis, steps });
const stairs = [
  { id:'st-1', room:'L02-stair-w1', flights:[flight([440,335,493,360],'x',11),flight([440,362,493,386],'x',11)], landings:[[493,335,518,386]].map(rectangle) },
  { id:'st-2', room:'L02-stair-w2', flights:[flight([445,940,500,964],'x',11),flight([445,967,500,993],'x',11)], landings:[[500,940,522,993]].map(rectangle) },
  { id:'st-3', room:'L02-stair-ne', flights:[flight([800,450,836,552],'y',18),flight([620,399,667,432],'x',10),flight([625,435,673,468],'x',10)], landings:[[800,426,836,450],[800,552,836,570]].map(rectangle) },
  { id:'st-4', room:'L02-stair-se', flights:[flight([800,770,836,881],'y',19),flight([625,883,674,905],'x',10),flight([620,908,667,930],'x',10)], landings:[[800,755,836,770],[800,881,836,903]].map(rectangle) },
];
const lifts = [
  ...[405,464,523].map((x,i)=>({id:`el-a${i+1}`,box:[x,588,x+45,626],front:31.905,stopX:[19.021,21.799,24.530][i],north:true})),
  ...[405,464,523].map((x,i)=>({id:`el-b${i+1}`,box:[x,700,x+45,738],front:28.614,stopX:[19.021,21.799,24.530][i],north:false})),
  {id:'el-service',box:[405,770,450,806],front:23.433,stopX:19.021,north:true},
].map(({box,front,stopX,north,id})=>{
  const poly=rectangle(box), door: [Pt,Pt]=[[stopX-.53,front],[stopX+.53,front]];
  const back=north?poly[2][1]:poly[0][1], x0=poly[0][0], x1=poly[1][0];
  return {id,poly,door,center:[(x0+x1)/2,(poly[0][1]+poly[2][1])/2] as Pt,walls:[
    {a:[x0,front] as Pt,b:[x0,back] as Pt,glass:false},
    {a:[x0,back] as Pt,b:[x1,back] as Pt,glass:false},
    {a:[x1,back] as Pt,b:[x1,front] as Pt,glass:false},
  ]};
});
export type CoreDrawing = {stairs: typeof stairs; lifts: typeof lifts};
const traced: CoreDrawing={stairs,lifts};
const cache=new WeakMap<Plan,CoreDrawing|null>();
const samePoints=(a: readonly Pt[], b: readonly number[][])=>a.length===b.length&&a.every((p,i)=>p.every((v,j)=>Math.abs(v-b[i][j])<0.00001));

/** Identity alone is insufficient: edited cores must not keep obsolete shafts or flights. */
export function referenceCores(plan: Plan, level: string): CoreDrawing|null {
  if(level!=='L02') return null;
  if(cache.has(plan)) return cache.get(plan)!;
  const matches=plan.vertical_links.length===registration.links.length&&registration.rooms.every(r=>{
    const actual=plan.rooms.find(a=>a.id===r.id&&a.level===level);
    return actual&&samePoints(actual.polygon,r.polygon);
  })&&registration.links.every(l=>{
    const actual=plan.vertical_links.find(a=>a.id===l.id&&a.type===l.type);
    return actual&&actual.stops.length===l.stops.length&&l.stops.every(s=>actual.stops.some(a=>a.level===s.level&&samePoints([a.point],[s.point])));
  });
  const result=matches?traced:null; cache.set(plan,result); return result;
}

export function cutCoreDoors<T extends {a: Pt;b: Pt}>(walls: T[], trace: CoreDrawing): T[] {
  return walls.flatMap(w=>{
    const dx=w.b[0]-w.a[0],dy=w.b[1]-w.a[1],L=Math.hypot(dx,dy);
    if(L<1e-9)return [];
    const ux=dx/L,uy=dy/L;
    const gaps=trace.lifts.flatMap(({door})=>{
      if(door.some(p=>Math.abs((p[0]-w.a[0])*uy-(p[1]-w.a[1])*ux)>.02))return [];
      const ts=door.map(p=>(p[0]-w.a[0])*ux+(p[1]-w.a[1])*uy).sort((a,b)=>a-b);
      return ts[1]>0&&ts[0]<L?[[Math.max(0,ts[0]),Math.min(L,ts[1])]]:[];
    }).sort((a,b)=>a[0]-b[0]);
    const ranges: number[][]=[];let from=0;
    for(const [a,b] of gaps){if(a>from)ranges.push([from,a]);from=Math.max(from,b);}
    if(from<L)ranges.push([from,L]);
    const p=(t:number):Pt=>[w.a[0]+t*ux,w.a[1]+t*uy];
    return ranges.filter(([a,b])=>b-a>.001).map(([a,b])=>({...w,a:p(a),b:p(b)}));
  });
}
