import fs from 'node:fs';
import * as core from './engine.mjs';
const dir=new URL('./',import.meta.url),base=JSON.parse(fs.readFileSync(new URL('baseline.plan.json',dir),'utf8'));
const definitions=[
  {id:'selective',label:'Clear the western aisle',tables:['L02-table-e-n-round-1-1','L02-table-e-n-round-2-1'],seatPattern:'^L02-seat-e-n-round-[12]-1-',description:'Remove the two informal tables and their eight seat targets between the western and central desk banks. Retain all desks, room boundaries and doors.'},
  {id:'both',label:'Clear both internal aisles',tables:['L02-table-e-n-round-1-1','L02-table-e-n-round-2-1','L02-table-e-n-round-1-2','L02-table-e-n-round-2-2'],seatPattern:'^L02-seat-e-n-round-[12]-[12]-',description:'Remove all four informal tables and sixteen seat targets in the north work area. Retain all desks, room boundaries and doors.'}
];
const manifest=[];
for(const d of definitions){
  const p=structuredClone(base),removedTargets=p.targets.filter(t=>new RegExp(d.seatPattern).test(t.id));
  p.obstacles=p.obstacles.filter(o=>!d.tables.includes(o.id));p.targets=p.targets.filter(t=>!removedTargets.some(r=>r.id===t.id));
  const loaded=core.loadPlan(p);if(Array.isArray(loaded))throw new Error(JSON.stringify(loaded));
  for(const key of ['rooms','doors','entrances','vertical_links','service_points'])if(JSON.stringify(p[key])!==JSON.stringify(base[key]))throw new Error(`${key} changed`);
  if(JSON.stringify(p.targets.filter(t=>t.type==='desk'))!==JSON.stringify(base.targets.filter(t=>t.type==='desk')))throw new Error('Desk changed');
  fs.writeFileSync(new URL(`${d.id}.plan.json`,dir),JSON.stringify(p,null,2));
  manifest.push({...d,removedTargets:removedTargets.map(t=>t.id),removedSeats:removedTargets.length,retainedDesks:p.targets.filter(t=>t.type==='desk').length,planHash:core.hashOf(loaded),warnings:loaded.warnings});
}
fs.writeFileSync(new URL('variants.json',dir),JSON.stringify(manifest,null,2));console.log(manifest.map(v=>({id:v.id,removedSeats:v.removedSeats,retainedDesks:v.retainedDesks,warnings:v.warnings.length})));
