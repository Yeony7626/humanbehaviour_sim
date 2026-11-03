import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createSim, loadPlan, copresence, gazeSamples, elementOf, staticMetrics, buildSpatial, MovementRecorder, verticalUse, type Actor, type Plan, type EventRecord } from '../src/index';

const source = () => JSON.parse(readFileSync(new URL('../../../fixtures/ground-ramps/native-bend.json', import.meta.url),'utf8'));
const plan = (raw: unknown): Plan => { const p=loadPlan(raw); if(Array.isArray(p)) throw new Error(JSON.stringify(p)); return p; };

it('normalises epsilon-tolerated native path length in both directions and excludes ramp samples from floor analyses', () => {
  const raw=source(); raw.vertical_links[0].ramp.length_m+=.005;
  const p=plan(raw), path=p.vertical_links[0].ramp!.path;
  const lengths=path.slice(1).map((q,i)=>Math.hypot(...q.map((x,k)=>x-path[i][k]))), total=lengths.reduce((a,b)=>a+b,0);
  const sim=createSim(p,{run:{seed:1,dt_s:.05,duration_s:35,walk_cell_m:.25,record_every_steps:1,snapshot_every_s:.05,snapshot_offset_s:0},population:{actors:[{arrive_s:0,entrance:'street',speed_mps:1.34,trips:false,depart:false,agenda:[{level:'G1',point:[4,5],dwell_s:1},{level:'G0',point:[1,1],dwell_s:100}]}]}});
  let samples=0;
  while(!sim.done) {
    sim.step(); const a=sim.actors[0]; if(a.state!==8) continue;
    samples++;
    const e=sim.events.filter(e=>e.kind==='ramp_traversal').at(-1);
    if(!e || e.kind!=='ramp_traversal') throw new Error('missing entry');
    const fraction=(sim.t-e.t0)/(e.t1-e.t0);
    let d=(e.from_level==='G0'?fraction:1-fraction)*total, i=0;
    while(i<lengths.length-1 && d>lengths[i]) d-=lengths[i++];
    const f=d/lengths[i];
    expect(a.x).toBeCloseTo(path[i][0]+(path[i+1][0]-path[i][0])*f,10);
    expect(a.y).toBeCloseTo(path[i][1]+(path[i+1][1]-path[i][1])*f,10);
    expect(gazeSamples(sim)).toEqual([]);
  }
  expect(samples).toBeGreaterThan(100);
  const rows=copresence(sim.plan,sim.snapshots,sim.log.frames,sim.max_actors);
  for(const e of sim.events) if(e.kind==='ramp_traversal') {
    for(const row of rows) if(row.t_s>e.t0 && row.t_s<e.t1) expect(row.present).toBe(0);
  }
});

it('does not promote an internal ramp into a typical-floor arrival', () => {
  const raw=source(); raw.levels.forEach((l: any)=>{l.kind='typical';delete l.grade;});raw.entrances=[];raw.doors=[];
  const errors=loadPlan(raw);expect(Array.isArray(errors)).toBe(true);
  if(Array.isArray(errors)) expect(errors.some(e=>e.code==='E_NO_ENTRANCE')).toBe(true);
});

it('returns loader errors for malformed ramp stops', () => {
  for (const stops of [null, {}, [null, {level:'G1',point:[4,5]}]]) {
    const raw=source();raw.vertical_links[0].stops=stops;
    const errors=loadPlan(raw);expect(Array.isArray(errors)).toBe(true);
    if(Array.isArray(errors)) expect(errors.some(e=>e.code==='E_LINK')).toBe(true);
  }
});

it('does not label a ramp as a queued stair or a stair/lift core', () => {
  const p=plan(source());
  expect(elementOf(p,'native-ramp')).toBeNull();
  expect(Object.values(staticMetrics(p,buildSpatial(p)).room_to_core_m)).toEqual([null,null]);
});

it('keeps a ramp observation in a trip without depositing floor flow', () => {
  const recorder=new MovementRecorder([{id:'G0',origin_xy:[0,0],cols:12,rows:12,cell_m:1},{id:'G1',origin_xy:[0,0],cols:12,rows:12,cell_m:1}],1,20);
  const observe=(t:number,state:number,level:number,x:number,y:number) => recorder.observe(t,[{id:0,state,level,x,y} as Actor],new Uint8Array([1]));
  observe(1,8,0,1,1); observe(2,8,0,4,1); observe(3,7,1,4,5);
  const m=recorder.result();expect(m.trips.n).toBe(1);expect([...m.trips.lv0]).toEqual([0]);expect([...m.trips.lv1]).toEqual([1]);
  expect([...m.walk].reduce((a,b)=>a+b,0)).toBe(0);
});

it('uses recorded ramp identity between actual entrance and interior door crossings', () => {
  const raw=source();
  raw.rooms.push({id:'destination',level:'G1',tag:'lobby',polygon:[[6,0],[10,0],[10,6],[6,6]]});
  raw.doors.push({id:'upper-door',level:'G1',segment:[[6,4.5],[6,5.5]]});
  const sim=createSim(plan(raw),{run:{seed:1,dt_s:.05,duration_s:40,walk_cell_m:.25,record_every_steps:1},population:{actors:[{arrive_s:0,entrance:'street',speed_mps:1.34,trips:false,agenda:[{level:'G1',point:[8,5],dwell_s:1}]}]}});
  while(!sim.done)sim.step();
  const doors=sim.events.filter(e=>e.kind==='door_crossing');
  expect(doors.some(e=>e.kind==='door_crossing' && e.door==='street-door')).toBe(true);
  expect(doors.some(e=>e.kind==='door_crossing' && e.door==='upper-door')).toBe(true);
  expect(sim.events.filter(e=>e.kind==='ramp_traversal')).toHaveLength(2);
  const use=verticalUse(sim.plan,sim.events);
  expect(use.stair_trips).toBe(0);expect(use.lift_trips).toBe(0);expect(use.stair_share).toBeNaN();
});

it('still counts the stair portion of a mixed ramp and stair journey', () => {
  const raw=source();
  raw.levels.push({id:'G2',elevation_m:4.25,kind:'typical'});
  raw.rooms.push({...structuredClone(raw.rooms[1]),id:'top',level:'G2'},{id:'destination',level:'G2',tag:'lobby',polygon:[[6,0],[10,0],[10,6],[6,6]]});
  raw.doors.push({id:'top-door',level:'G2',segment:[[6,4.5],[6,5.5]]});
  raw.vertical_links.push({id:'upper-stair',level:'G1',type:'stair',stops:[{level:'G1',point:[4,5]},{level:'G2',point:[4,5]}],stair:{width_m:1.2,length_m:5.6}});
  const sim=createSim(plan(raw),{run:{seed:1,dt_s:.05,duration_s:80,walk_cell_m:.25,record_every_steps:1},population:{actors:[{arrive_s:0,entrance:'street',speed_mps:1.34,trips:false,agenda:[{level:'G2',point:[8,5],dwell_s:1}]}]}});
  while(!sim.done)sim.step();
  expect(sim.events.filter(e=>e.kind==='ramp_traversal')).toHaveLength(2);
  const use=verticalUse(sim.plan,sim.events);
  expect(use.stair_trips).toBe(2);expect(use.lift_trips).toBe(0);expect(use.stair_share).toBe(1);
});

it('keeps physical ramp times separate from step-end door times, including a subsequent lift', () => {
  const raw=source();
  raw.levels.push({id:'G2',elevation_m:4.25,kind:'typical'});
  raw.rooms.push({...structuredClone(raw.rooms[1]),id:'top',level:'G2'});
  for(const level of ['G1','G2'])raw.rooms.push({id:`annex-${level}`,level,tag:'lobby',polygon:[[6,0],[10,0],[10,6],[6,6]]});
  raw.doors.push({id:'upper-door',level:'G1',segment:[[6,4.5],[6,5.5]]},{id:'top-door',level:'G2',segment:[[6,4.5],[6,5.5]]});
  raw.vertical_links.push({id:'lift',level:'G1',type:'elevator',stops:[{level:'G1',point:[4,5]},{level:'G2',point:[4,5]}],elevator:{car_capacity:13}});
  const p=plan(raw);
  const events:EventRecord[]=[
    {kind:'door_crossing',actor:0,door:'street-door',t:.1,dir:'ba'},
    {kind:'ramp_traversal',actor:0,link:'native-ramp',from_level:'G0',to_level:'G1',t0:.02,t1:.08,length_m:raw.meta.length_m},
    {kind:'door_crossing',actor:0,door:'upper-door',t:.1,dir:'ab'},
  ];
  const use=verticalUse(p,events);expect(use.stair_trips).toBe(0);expect(use.lift_trips).toBe(0);expect(use.stair_share).toBeNaN();
  events.push({kind:'queue',actor:0,queue:'lift:G1',t_join:.085,t_served:.095},{kind:'door_crossing',actor:0,door:'top-door',t:.1,dir:'ab'});
  const mixed=verticalUse(p,events);expect(mixed.stair_trips).toBe(0);expect(mixed.lift_trips).toBe(1);expect(mixed.stair_share).toBe(0);
});
