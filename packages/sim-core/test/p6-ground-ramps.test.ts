// Independent gate-author baseline: spec §13 ground_ramps (owner 2026-11-02), contracts §1.2 / §3.1 / §7.2.
// Tests use public index.ts only. JSON roundtrip covers the core record; browser reader/persistence/export and visual
// legibility are separate UI gates. Future additive variants are inspected structurally until their types exist.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  loadPlan, buildSpatial, Router, createSim, decodeFrame, canonicalJson, configHash, walkHash, hashOf,
  KEYFRAME_VERSION, STREAMS, createStreams, isTransit, isDwelling, counted, createCountLines, TrajectoryRecorder, EncounterDetector,
  type Plan, type Sim, type ScriptedActor, type PartialRunConfig,
} from '../src/index';
const fx = (name: string): any => JSON.parse(readFileSync(new URL(`../../../fixtures/ground-ramps/${name}.json`, import.meta.url), 'utf8'));
const BASE = fx('native-bend'), LEGACY = fx('legacy-control'), PINS = fx('legacy-pins');
const DT = .05, LENGTH = Math.hypot(3,.4) + Math.hypot(4,.35);
const ENV = { run_id:'ramp-gate', build_hash:'ground-ramp-prebuild-control', engine:'V8' };
const load = (raw: unknown): Plan => { const p=loadPlan(raw); if(Array.isArray(p))throw Error(JSON.stringify(p));return p; };
const errors = (raw: unknown) => { const p=loadPlan(raw);return Array.isArray(p)?p.map(e=>e.code):[]; };
const run = (s:Sim) => { while(!s.done)s.step();return s; };
const through = (s:Sim,t:number) => { while(s.t<t-1e-9&&!s.done)s.step(); };
const entries = (s:Sim): any[] => s.events.filter((e:any)=>e.kind==='ramp_traversal');
const sha = (x:Uint8Array|string) => createHash('sha256').update(x).digest('hex');
const close = (a:number,b:number,tol=1e-9) => expect(Math.abs(a-b),`${a} vs ${b}`).toBeLessThanOrEqual(tol);
const actor = (extra:Partial<ScriptedActor>={}):ScriptedActor => ({
  arrive_s:0,entrance:'street',trips:false,role:'occupant',
  agenda:[{level:'G1',point:[4,5],dwell_s:1},{level:'G0',point:[1,1],dwell_s:100}],depart:false,...extra,
});
const config = (actors=[actor()],duration_s=35,share=.5):PartialRunConfig => ({
  run:{seed:42,dt_s:DT,duration_s,walk_cell_m:.25,record_every_steps:1,snapshot_every_s:DT,snapshot_offset_s:0},
  population:{actors},parameters:{vertical:{stair_share:{up:{'1':share,'2':share,'3+':share},down:{'1':share,'2':share,'3+':share}}}},
});
const make = (raw=BASE,cfg=config()) => createSim(load(raw),cfg,ENV);
const frames = (s:Sim) => Array.from({length:s.log.count},(_,k)=>decodeFrame(s.log.frames,k,s.max_actors));
const add = (a:number[]) => a.reduce((s,x)=>s+x,0);
// Independent oracle for this hand-calculated two-segment fixture, not a production interpolation helper.
function expectedXYZ(e:any,t:number) {
  const f=Math.max(0,Math.min(1,(t-e.t0)/(e.t1-e.t0)));
  const d=(e.from_level==='G0'?f:1-f)*LENGTH, first=Math.hypot(3,.4);
  return d<=first ? [1+3*d/first,1,.4*d/first] : [4,1+4*(d-first)/Math.hypot(4,.35),.4+.35*(d-first)/Math.hypot(4,.35)];
}

describe('P6 whole-ground cross-level ramps',()=>{
  it('ground_ramps.validated_native_geometry',()=>{
    const p=load(BASE), l:any=p.vertical_links[0];
    expect(p.schema_version).toBe('1.0');expect(l.ramp).toEqual(BASE.vertical_links[0].ramp);
    expect(l.exit).toBe(false);expect(l.stair).toBeUndefined();expect(l.elevator).toBeUndefined();
    expect(l.stops.map((s:any)=>s.room)).toEqual(['lower','upper']);
    close(BASE.meta.length_m,LENGTH);expect(p.entrances.map(e=>e.id)).toEqual(['street']);
    const cases:[string,(r:any,l:any)=>void,string?][]=[
      ['missing geometry',(_,l)=>delete l.ramp],['wrong geometry',(_,l)=>l.ramp='unknown'],['non-array path',(_,l)=>l.ramp.path={}],['2D path',(_,l)=>l.ramp.path[1]=[4,1]],
      ...['rise_m','length_m','width_m','speed_factor'].flatMap(k=>[
        [`missing ${k}`,(_:any,l:any)=>delete l.ramp[k]],
        ...[NaN,Infinity,-Infinity,0,-1].map(v=>[`${k}=${v}`,(_:any,l:any)=>l.ramp[k]=v]),
      ] as [string,(r:any,l:any)=>void][]),
      ['factor >1',(_,l)=>l.ramp.speed_factor=1.01],
      ['path missing',(_,l)=>delete l.ramp.path],['path short',(_,l)=>l.ramp.path=[[1,1,0]]],
      ['zero segment',(_,l)=>l.ramp.path.splice(1,0,[1,1,0])],
      ...[0,1,2].flatMap(axis=>[NaN,Infinity,-Infinity].map(v=>[`path axis ${axis}=${v}`,(_:any,l:any)=>l.ramp.path[1][axis]=v] as [string,(r:any,l:any)=>void])),
      ['one stop',(_,l)=>l.stops.pop()],['three stops',(_,l)=>l.stops.push({...l.stops[0]})],
      ['same level',(_,l)=>l.stops[1].level='G0'],['equal elevation',(r)=>r.levels[1].elevation_m=0],
      ['stated room',(_,l)=>l.stops[0].room='upper'],['stair payload',(_,l)=>l.stair={width_m:1.2}],
      ['elevator payload',(_,l)=>l.elevator={car_capacity:13}],['exit',(_,l)=>l.exit=true],
      ['wrong first level',(_,l)=>l.level='G1'],
      ['outside landing',(_,l)=>{l.stops[1].point=[8,5];l.ramp.path[2]=[8,5,.75];l.ramp.length_m=Math.hypot(3,.4)+Math.hypot(4,4,.35);},'E_LINK_STOP'],
    ];
    for(const [name,edit,code='E_LINK'] of cases){const r=structuredClone(BASE);edit(r,r.vertical_links[0]);expect(errors(r),name).toContain(code);}
    for(const delta of [.005,.02])for(const field of ['rise_m','length_m','endpoint']){
      const r=structuredClone(BASE),l=r.vertical_links[0];
      if(field==='endpoint')l.ramp.path[0][0]+=delta;else l.ramp[field]+=delta;
      if(delta===.005)expect(errors(r),`${field}: epsilon accepted`).toEqual([]);
      else expect(errors(r),`${field}: epsilon rejected`).toContain('E_LINK');
    }
    const entrance=structuredClone(BASE);entrance.entrances.push({id:'bad',level:'G0',vertical_link:'native-ramp',kind:'stair',arrival_share:0});
    expect(errors(entrance)).toContain('E_ENTRANCE_KIND');
    const noArrival=structuredClone(BASE);noArrival.entrances=[];
    const no=loadPlan(noArrival);expect(Array.isArray(no),'internal ramp cannot supply grade arrival').toBe(true);
  });

  it('ground_ramps.route_cost_and_access',()=>{
    const p=load(BASE), sp=buildSpatial(p,{walk_cell_m:.25,walk_mps:1.7}),router=new Router({...sp,plan:p},1.7,.48);
    const edge:any=sp.graph.edges.find((e:any)=>e.kind==='ramp');expect(edge).toMatchObject({via:'native-ramp',wait_s:0});close(edge.cost_s,LENGTH/(1.7*.9));
    for(const reverse of [false,true])for(const opts of [{access:0,no_stair:true},{access:0,no_stair:false,vertical:'elevator' as const}]){
      const from={level:reverse?1:0,p:(reverse?[4,5]:[1,1]) as [number,number]},to={level:reverse?0:1,p:(reverse?[1,1]:[4,5]) as [number,number]};
      const r=router.route(from,to,opts);expect(r).not.toBeNull();const l:any=r!.legs.find((x:any)=>x.kind==='ramp-link');
      expect(l).toMatchObject({kind:'ramp-link',link:'native-ramp',from_level:from.level,to_level:to.level,from:from.p,to:to.p});
      expect(l.threshold).toBeUndefined();close(l.length_m,LENGTH);close(l.speed_factor,.9);close(l.duration_s,LENGTH/(1.7*.9));
    }
    // A restricted intermediate landing, not origin/destination: two ramps in series via staff room G1.
    const restricted=structuredClone(BASE);restricted.rooms[1].access='staff';
    restricted.levels.push({id:'G2',elevation_m:1.5,kind:'typical',floor_to_floor_m:3});
    restricted.rooms.push({...structuredClone(restricted.rooms[0]),id:'top',level:'G2'});
    restricted.vertical_links.push({id:'second',level:'G1',type:'ramp',stops:[{level:'G1',point:[4,5]},{level:'G2',point:[1,1]}],ramp:{rise_m:.75,length_m:LENGTH,width_m:1.2,speed_factor:.9,path:[[4,5,.75],[4,1,1.1],[1,1,1.5]]}});
    const rp=load(restricted),rs=buildSpatial(rp),rr=new Router({...rs,plan:rp},1.34,.48),from={level:0,p:[1,1] as [number,number]},to={level:2,p:[1,1] as [number,number]};
    expect(rr.route(from,to,{access:0,no_stair:true,dest:2})).toBeNull();expect(rr.route(from,to,{access:3,no_stair:true,dest:2})).not.toBeNull();
    const removed=structuredClone(BASE);removed.vertical_links=[];const np=load(removed),ns=buildSpatial(np),nr=new Router({...ns,plan:np},1.34,.48);
    expect(nr.route(from,{level:1,p:[4,5]})).toBeNull();expect(nr.graphCost(0,1)).toBe(Infinity);
    const s=run(make(removed));expect(s.warnings.some(w=>/^W_NO_ROUTE actor 0 /.test(w))).toBe(true);
    expect(frames(s).flatMap(f=>f.actors).some(a=>a.state!==0&&a.level===1)).toBe(false);
  });

  it('ground_ramps.native_path_time_distance_and_identity',()=>{
    const raw=structuredClone(BASE);raw.count_lines=[{id:'transit-only',level:'G0',segment:[[2.5,0],[2.5,2]]}];
    const s=make(raw), observations:any[]=[], lines=createCountLines(s.plan);
    const tr=new TrajectoryRecorder(s.max_actors,DT);
    while(!s.done){const before=s.accumulators.density.map(g=>add([...g])),prior=s.actors[0].state;s.step();const a=s.actors[0];
      if(prior===8&&a.state===8)s.accumulators.density.forEach((g,i)=>close(add([...g]),before[i]));observations.push({t:s.t,...a});lines.observe(s.t,s.frame());tr.observe(s.t,s.actors,s.purposes());
      if(a.state===8){expect(isTransit(8)).toBe(true);expect(isDwelling(8)).toBe(false);expect(counted(a)).toBe(false);expect(add(Object.values(s.snapshot().per_space))).toBe(0);}
    }
    s.events.forEach(e=>lines.event(e));const ev=entries(s);expect(ev).toHaveLength(2);
    expect(ev.map(e=>[e.from_level,e.to_level])).toEqual([['G0','G1'],['G1','G0']]);
    const speed=s.actors[0].free_speed;
    for(const e of ev){
      expect(e).toEqual({kind:'ramp_traversal',link:'native-ramp',actor:0,from_level:e.from_level,to_level:e.to_level,t0:e.t0,t1:e.t1,length_m:LENGTH});
      close(e.t1-e.t0,LENGTH/(speed*.9));
      const obs=observations.filter(o=>o.state===8&&o.t>=e.t0-1e-9&&o.t<=e.t1+1e-9);expect(obs.length).toBeGreaterThan(20);
      close(obs.length*DT,e.t1-e.t0,DT+1e-9);
      let early=false,late=false;
      for(const o of obs){const xyz=expectedXYZ(e,o.t);close(o.x,xyz[0],1e-6);close(o.y,xyz[1],1e-6);close(o.speed,speed*.9);expect(o.level).toBe(e.from_level==='G0'?0:1);
        if(xyz[2]<.35)early=true;if(xyz[2]>.45)late=true;
        // Z independently follows each segment's rise; XY cannot follow a chord between the landings.
        close(xyz[2],xyz[0]<4-1e-9?(xyz[0]-1)*.4/3:.4+(xyz[1]-1)*.35/4,1e-6);
        close(o.heading,xyz[0]<4-1e-8?(e.from_level==='G0'?0:Math.PI):(e.from_level==='G0'?Math.PI/2:-Math.PI/2),1e-6);
      }
      expect(early&&late,'samples on both sides of bend').toBe(true);
      const landed=observations.find(o=>o.t>=e.t1-1e-9&&o.state!==8&&o.level===(e.to_level==='G0'?0:1));expect(landed).toBeDefined();close(landed.t,e.t1,DT+1e-9);const endpoint=e.to_level==='G0'?[1,1,0]:[4,5,.75];close(landed.x,endpoint[0],1e-6);close(landed.y,endpoint[1],1e-6);expectedXYZ(e,e.t1).forEach((v,i)=>close(v,endpoint[i],1e-6));
      const previous=observations.filter(o=>o.t<e.t0).at(-1);expect(previous).toBeDefined();
      close(landed.distance_m-previous.distance_m,LENGTH, speed*DT+1e-6); // exact native contribution below via same-origin control
    }
    for(const f of frames(s))if(f.actors[0].state===8){const e=ev.find(e=>f.t_s>=e.t0-1e-5&&f.t_s<=e.t1+1e-5);expect(e).toBeDefined();const xyz=expectedXYZ(e,f.t_s);close(f.actors[0].x,xyz[0],1e-5);close(f.actors[0].y,xyz[1],1e-5);}
    expect(s.events.filter((e:any)=>(e.kind==='queue'&&e.queue==='native-ramp')||(e.kind==='door_crossing'&&e.door==='native-ramp'))).toEqual([]);
    const drawn=lines.result().lines.find(l=>l.id==='transit-only')!;expect(add([...drawn.plus,...drawn.minus])).toBe(0);
    const metrics=s.runRecord().summary.metrics;expect(metrics.ramp_traversals).toBe(2);close(metrics.ramp_distance_m,2*LENGTH);close(metrics.ramp_travel_s,ev.reduce((n,e)=>n+e.t1-e.t0,0));
    expect(s.events.filter(e=>e.kind==='queue')).toEqual([]);expect(frames(s).flatMap(f=>f.actors).some(a=>a.state===4||a.state===5)).toBe(false);
    expect(Object.entries(metrics).filter(([k])=>/^(stair|lift).*traversal/.test(k)).every(([,v])=>v===0)).toBe(true);
    const detector=new EncounterDetector({r_m:2,T_s:.1,facing_deg:60},DT,['G0','G1']),enc:any[]=[];
    for(let n=0;n<20;n++)detector.step(n,[{id:0,x:2,y:1,level:0,heading:0,state:8,event:-1},{id:1,x:2.1,y:1,level:0,heading:Math.PI,state:7,event:-1}],enc);detector.flush(20,enc);expect(enc).toEqual([]);
    const traj=tr.result();expect([...traj.st]).toContain(8);
    for(let i=0;i<traj.st.length;i++)if(traj.st[i]===8){const tick=[...traj.off].findIndex((o,k)=>k<traj.t.length&&i>=o&&i<traj.off[k+1]);const t=traj.t[tick],e=ev.find(e=>t>=e.t0-1e-5&&t<=e.t1+1e-5);expect(e).toBeDefined();const xyz=expectedXYZ(e,t);close(traj.x[i],xyz[0],1e-5);close(traj.y[i],xyz[1],1e-5);}
    // Compare an identical out-and-back agenda with the origin-only agenda: ramp contribution exactly once each way.
    const origin=run(make(BASE,config([actor({agenda:[{level:'G0',point:[1,1],dwell_s:100}]})])));
    const a=s.runRecord().summary.per_role.occupant,b=origin.runRecord().summary.per_role.occupant;
    close(ev[0].t0,b.travel_time_s_mean,DT+1e-9); // no added wait at ramp origin
    close(a.distance_m_mean-b.distance_m_mean,2*LENGTH,1e-6);close(a.travel_time_s_mean-b.travel_time_s_mean,add(ev.map(e=>e.t1-e.t0)),2*DT+1e-9);
    const durations=[1,.5].map(factor=>{const r=structuredClone(BASE);r.vertical_links[0].ramp.speed_factor=factor;const x=run(make(r,config([actor({speed_mps:1.34})],50)));return entries(x)[0].t1-entries(x)[0].t0;});close(durations[1],2*durations[0],DT);
    const mid=(ev[0].t0+ev[0].t1)/2,short=run(make(BASE,config([actor()],Math.floor(mid/DT)*DT)));
    expect(entries(short)).toHaveLength(1);expect(short.runRecord().summary.metrics.ramp_traversals).toBe(0);expect(short.actors[0].state).toBe(8);expect(short.actors[0].level).toBe(0);expect(entries(short)[0].t1).toBeGreaterThan(short.config.run.duration_s!);expect(short.runRecord().summary.metrics.ramp_distance_m).toBe(0);expect(short.runRecord().summary.metrics.ramp_travel_s).toBe(0);
  });

  it('ground_ramps.choice_and_legacy_determinism',()=>{
    const legacy=run(createSim(load(LEGACY),PINS.config,ENV));expect(hashOf(legacy.plan)).toBe(PINS.plan_hash);expect(configHash(legacy.config)).toBe(PINS.config_hash);expect(walkHash(legacy.plan)).toBe(PINS.walk_hash);
    expect(sha(legacy.log.bytes())).toBe(PINS.frames);expect(sha(JSON.stringify(legacy.events))).toBe(PINS.events);expect(sha(canonicalJson(legacy.runRecord()))).toBe(PINS.record);
    const alternatives=structuredClone(BASE);alternatives.vertical_links.push({id:'slow-stair',level:'G0',type:'stair',stops:structuredClone(BASE.vertical_links[0].stops),stair:{width_m:1.2,length_m:100}}, {id:'slow-lift',level:'G0',type:'elevator',stops:structuredClone(BASE.vertical_links[0].stops),elevator:{car_capacity:13,interval_s:1000,travel_s_per_level:100}});
    const sims=[0,1].flatMap(share=>[{}, {always_lift:true},{impaired:true}].map(flags=>run(make(alternatives,config([actor(flags)],35,share)))));
    for(const s of sims){expect(entries(s)).toHaveLength(2);expect(entries(s)).toEqual(entries(sims[0]));
      // Keyframe public v7 header is 9 floats then six numbers per stream. No stair-choice draw on ramp journeys.
      const k=new Float64Array(s.keyframe()),initial=createStreams(42),offset=9+STREAMS.indexOf('movement')*6;
      initial.movement.normal(0,1); // one sampled speed; stair-choice uses the same movement stream
      expect([...k.slice(offset,offset+6)]).toEqual(initial.movement.state());
    }
    const a=run(make()),b=run(make());expect(a.log.bytes()).toEqual(b.log.bytes());expect(a.events).toEqual(b.events);expect(canonicalJson(a.runRecord())).toBe(canonicalJson(b.runRecord()));
    const together=()=>run(make(BASE,config([actor(),actor()],45))),x=together(),y=together();expect(x.events).toEqual(y.events);expect(x.log.bytes()).toEqual(y.log.bytes());
    const first=entries(x).filter(e=>e.from_level==='G0');expect(first.map(e=>e.actor)).toEqual([0,1]);
    const threshold=JSON.parse(readFileSync(new URL('../../../fixtures/thresholds/steps-ramp.json',import.meta.url),'utf8')),m=threshold.meta.ramp;
    threshold.doors=threshold.doors.filter((d:any)=>d.id!=='t-steps');
    const old=run(createSim(load(threshold),{run:{seed:1,dt_s:DT,duration_s:120,walk_cell_m:threshold.meta.walk_cell_m,record_every_steps:1},population:{actors:[{arrive_s:0,entrance:m.entrance,speed_mps:1.34,agenda:[{level:'L00',point:m.goal,dwell_s:100}],depart:false}]}},ENV));
    expect(frames(old).flatMap(f=>f.actors).some(a=>a.state===5)).toBe(true);expect(frames(old).flatMap(f=>f.actors).some(a=>a.state===8)).toBe(false);
    expect(old.events.some(e=>e.kind==='door_crossing'&&e.door==='t-ramp')).toBe(true);expect(entries(old)).toEqual([]);
  });

  it('ground_ramps.resume_and_record_compatibility',()=>{
    const continuous=run(make()),ev=entries(continuous);expect(ev).toHaveLength(2);expect(KEYFRAME_VERSION).toBe(7);expect(continuous.frame_stride).toBe(2+6*continuous.max_actors);
    const points=ev.flatMap(e=>[Math.max(0,Math.floor(e.t0/DT)*DT-DT),(e.t0+e.t1)/2,Math.ceil(e.t1/DT)*DT+DT]);
    for(const at of points){
      const x=make();through(x,at);const k=x.keyframe();expect(new Float64Array(k)[0]).toBe(7);const state={...x.actors[0]};x.step(7);x.restore(k);
      expect(x.actors[0].state).toBe(state.state);close(x.actors[0].s,state.s);close(x.actors[0].x,state.x);close(x.actors[0].y,state.y);run(x);
      expect(x.log.bytes(),`restore ${at}`).toEqual(continuous.log.bytes());expect(x.events).toEqual(continuous.events);expect(x.accumulators).toEqual(continuous.accumulators);expect(new Uint8Array(x.keyframe())).toEqual(new Uint8Array(continuous.keyframe()));
      const fresh=make(),hdr=new Float64Array(k),fc=hdr[2],ec=hdr[3],sc=hdr[4];fresh.restore(k);run(fresh);
      expect(fresh.log.bytes()).toEqual(continuous.log.bytes().subarray(fc*continuous.frame_stride*4));expect(fresh.events.slice(ec)).toEqual(continuous.events.slice(ec));expect(fresh.snapshots.slice(sc)).toEqual(continuous.snapshots.slice(sc));expect(fresh.accumulators).toEqual(continuous.accumulators);
      const fk=new Float64Array(fresh.keyframe()),ck=new Float64Array(continuous.keyframe());expect([...fk.slice(0,2)]).toEqual([...ck.slice(0,2)]);expect([...fk.slice(3)]).toEqual([...ck.slice(3)]);
    }
    expect(continuous.runRecord().record_version).toBe('1.1');const unused=run(make(BASE,config([actor({agenda:[{level:'G0',point:[1,1],dwell_s:100}]})])));expect(unused.runRecord().record_version).toBe('1.1');expect(entries(unused)).toEqual([]);
    const old=run(createSim(load(LEGACY),PINS.config,ENV));expect(old.runRecord().record_version).toBe('1.0');expect(Object.keys(old.runRecord().summary.metrics).some(k=>k.startsWith('ramp_'))).toBe(false);
    for(const s of [continuous,old]){const artifact={record:s.runRecord(),plan:s.plan,events:s.events},persisted=JSON.parse(canonicalJson(artifact));expect(canonicalJson(persisted)).toBe(canonicalJson(artifact));expect(persisted.record.record_version).toBe(s===old?'1.0':'1.1');if(s===continuous){expect(persisted.events.filter((e:any)=>e.kind==='ramp_traversal')).toEqual(ev);expect(persisted.plan.vertical_links[0].ramp.path).toEqual(BASE.vertical_links[0].ramp.path);}}
  });
});
