// Gate-author: spec §7.1 / §13 vertical correction. Only public core API; no production routing helpers duplicated.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createSim, loadPlan, decodeFrame, STATE, Q, KEYFRAME_VERSION, type Sim, type Plan, type ScriptedActor, type PartialRunConfig, type EventRecord } from '../src/index';

const fixture = JSON.parse(readFileSync(new URL('../../../fixtures/vertical-choice/four-level.json', import.meta.url), 'utf8'));
const M = fixture.meta;
const load = (r: unknown): Plan => { const p=loadPlan(r);if(Array.isArray(p))throw new Error(JSON.stringify(p));return p; };
const raw = (ids=['A','B','stair']) => {const r=structuredClone(fixture);r.vertical_links=ids.flatMap(id=>r.vertical_links.filter((l:{id:string;type:string})=>id==='stair'?l.type==='stair':l.id===id));return r;};
const actor = (from='L0',to='L1',extra: Partial<ScriptedActor>&{always_lift?:boolean}={}): ScriptedActor => ({arrive_s:0,entrance:`e-${from}`,speed_mps:1.34,agenda:[{level:to,point:[3,5],dwell_s:1000}],depart:false,...extra});
const config = (actors: ScriptedActor[], seed=42, share?: number): PartialRunConfig => ({
  run:{seed,dt_s:M.dt_s,duration_s:45,walk_cell_m:.5,record_every_steps:1,snapshot_every_s:1,snapshot_offset_s:0},population:{actors},
  parameters:{speed:{free_sd_mps:0},stair:{free_sd_mps:0},...(share===undefined?{}:{vertical:{stair_share:{up:{'1':share,'2':share,'3+':share},down:{'1':share,'2':share,'3+':share}}}})},
});
const finish = (s:Sim)=>{while(!s.done)s.step();return s;};
const through = (s:Sim,t:number)=>{while(s.t<t-1e-8&&!s.done)s.step();};
const boards = (s:Sim)=>s.events.filter((e): e is Extract<EventRecord,{kind:'queue'}>=>e.kind==='queue'&&/^(A|B|other-origin|other-destination|skip):/.test(e.queue));
const setClocks=(s:Sim,arrivals:Record<string,number>)=>{s.movement.elev.next.fill(1000);s.movement.elev.stops.forEach((stop,i)=>{if(arrivals[stop.key]!==undefined)s.movement.elev.next[i]=arrivals[stop.key];});};
function bank(ids=['A','B'], clocks:Record<string,number>={'A:L0':20,'B:L0':10}, count=3){
  const s=createSim(load(raw(ids)),config(Array.from({length:count},()=>actor('L0','L1',{impaired:true}))));
  setClocks(s,clocks);through(s,8);
  expect(s.actors.every(a=>a.q_kind===Q.elevator),'fixture precondition: all riders queued by 8 s').toBe(true);
  // Hand fixture specifies simultaneous joins; keep routes/locations from the real simulation.
  s.actors.forEach(a=>{a.q_join=0;});return s;
}
const digest=(x:Uint8Array|string)=>createHash('sha256').update(x).digest('hex');
const mode=(p:Plan,seed:number,from:string,to:string,share?:number)=>{
  const s=createSim(p,config([actor(from,to)],seed,share));s.step(2);
  const leg=s.actors[0].route?.legs.find(l=>l.kind==='stair'||l.kind==='elevator');
  expect(leg,`seed ${seed} ${from}→${to}: a committed vertical route`).toBeDefined();return leg!.kind;
};

describe('P6 vertical choice correction',()=>{
  it('vertical.bank_first_available_capacity_fifo',()=>{
    for(const ids of [['A','B'],['B','A']]){
      const s=bank(ids);through(s,9.9);expect(boards(s)).toHaveLength(0);through(s,10);
      expect(boards(s).map(e=>[e.actor,e.queue,e.t_served])).toEqual([[0,'B:L0',10],[1,'B:L0',10]]);
      expect(s.actors[2].q_join).toBe(0);through(s,20);
      expect(boards(s).map(e=>[e.actor,e.queue,e.t_served])).toEqual([[0,'B:L0',10],[1,'B:L0',10],[2,'A:L0',20]]);
    }
    const samePass=bank(['A','B'],{'A:L0':M.same_pass.A,'B:L0':M.same_pass.B});through(samePass,M.same_pass.world_pass);
    expect(boards(samePass).map(e=>[e.actor,e.queue])).toEqual([[0,'B:L0'],[1,'B:L0'],[2,'A:L0']]);
    for(const ids of [['A','B'],['B','A']]){
      const ties=bank(ids,{'A:L0':10,'B:L0':10});through(ties,10);
      expect(boards(ties)[0].queue).toBe(`${ids[0]}:L0`);
    }
  });

  it('vertical.bank_destination_and_lobby_isolation',()=>{
    const ids=['A','B','other-origin','skip','other-destination'];
    const s=bank(ids,{'other-origin:L0':9,'skip:L0':9,'other-destination:L0':9,'A:L0':20,'B:L0':10});
    expect(Object.values(s.movement.elev.lengths([...s.actors])).reduce((a,b)=>a+b,0)).toBe(3);
    expect(Object.entries(s.snapshot().queues).filter(([k])=>k.includes(':L')).reduce((a,[,n])=>a+n,0)).toBe(3);
    through(s,9);expect(boards(s)).toHaveLength(0);through(s,10);
    expect(boards(s).map(e=>e.queue)).toEqual(['B:L0','B:L0']);
    const leg=s.actors[0].route!.legs.find(l=>l.kind==='elevator');
    expect(leg?.kind).toBe('elevator');if(leg?.kind!=='elevator')throw new Error('missing boarded leg');
    expect(leg.link).toBe('B');expect(leg.to).toEqual(M.actual_destination_B);
    const waitingLeg=s.actors[2].route!.legs.find(l=>l.kind==='elevator');
    expect(waitingLeg?.kind==='elevator'&&waitingLeg.link).toBe('A'); // switching B cannot mutate a shared cached route
    through(s,14);
    expect(s.actors[0].level).toBe(s.plan.levels.findIndex(l=>l.id==='L1'));
    expect(Math.hypot(s.actors[0].x-M.actual_destination_B[0],s.actors[0].y-M.actual_destination_B[1])).toBeLessThanOrEqual(s.plan.epsilon_m);
    finish(s);expect(new Set(boards(s).map(e=>e.queue.split(':')[0])).size).toBe(M.eligible_cars);
    expect(s.actors.every(a=>a.level===s.plan.levels.findIndex(l=>l.id==='L1')&&a.state===STATE.standing)).toBe(true);
    // All onward points stay in main lobby; the separating wall x=6 has no opening.
    for(let k=0;k<s.log.count;k++){const frame=s.log.frames.subarray(k*s.frame_stride,(k+1)*s.frame_stride);for(let i=0;i<3;i++)if(frame[2+6*i+5]>0)expect(frame[2+6*i]).toBeLessThan(6);}
    const control=createSim(load(raw(['A'])),config([actor('L0','L1',{impaired:true})]));setClocks(control,{'A:L0':10});finish(control);
    const pins=JSON.parse(readFileSync(new URL('../../../fixtures/vertical-choice/single-link-pins.json',import.meta.url),'utf8'));
    expect(digest(control.log.bytes())).toBe(pins.frames_sha256);expect(digest(JSON.stringify(control.events))).toBe(pins.events_sha256);
  });

  it('vertical.stair_share_by_floors',{timeout:120_000},()=>{
    const p=load(raw()), r=raw();r.levels=[r.levels[2],r.levels[0],r.levels[3],r.levels[1]];const reordered=load(r);
    const cases:[string,string,number][]=[['L0','L1',.5],['L0','L2',.2],['L0','L3',0],['L3','L2',.6],['L3','L1',.3],['L3','L0',0]];
    for(const [from,to,share] of cases){let stairs=0;
      for(let seed=1;seed<=400;seed++){const m=mode(p,seed,from,to);stairs+=Number(m==='stair');expect(mode(reordered,seed,from,to),`${from}→${to} seed ${seed}: order invariant`).toBe(m);}
      if(share===0)expect(stairs).toBe(0);else expect(Math.abs(stairs/400-share),`${from}→${to}: ${stairs}/400`).toBeLessThanOrEqual(.08);
    }
    for(const share of [0,1]){let stairs=0;for(let seed=1;seed<=400;seed++)stairs+=Number(mode(p,seed,'L0','L1',share)==='stair');expect(stairs).toBe(400*share);}
  });

  it('vertical.always_lift_and_fallback',()=>{
    for(const protection of [{always_lift:true},{impaired:true}]){
      const s=createSim(load(raw()),config([actor('L0','L1',protection)],42,1));s.step(2);
      expect(s.actors[0].route!.legs.some(l=>l.kind==='stair'||l.kind==='steps')).toBe(false);
      const blocked=createSim(load(raw(['stair'])),config([actor('L0','L1',protection)],42,1));finish(blocked);
      expect(blocked.warnings.some(w=>w.startsWith('W_NO_ROUTE actor 0'))).toBe(true);
      expect(blocked.actors[0].level).toBe(0);
      const stepRaw=JSON.parse(readFileSync(new URL('../../../fixtures/thresholds/steps-ramp.json',import.meta.url),'utf8'));
      stepRaw.doors=stepRaw.doors.filter((d:{id:string})=>d.id!=='t-ramp');
      const steps=createSim(load(stepRaw),config([{...actor(),entrance:'eS',agenda:[{level:'L00',point:[16,1.5]}],...protection}],42,1));finish(steps);
      expect(steps.warnings.some(w=>w.startsWith('W_NO_ROUTE actor 0'))).toBe(true);
      expect(steps.events.some(e=>e.kind==='door_crossing'&&e.door==='t-steps')).toBe(false);
    }
    for(const [ids,preference,expected] of [[['stair'],0,'stair'],[['A'],1,'elevator']] as const){
      const s=createSim(load(raw([...ids])),config([actor()],42,preference));setClocks(s,{'A:L0':10});s.step(2);
      expect(s.actors[0].route!.legs.some(l=>l.kind===expected)).toBe(true);finish(s);expect(s.actors[0].state).toBe(STATE.standing);expect(s.actors[0].level).toBe(1);
    }
    // Existing access contract: a protected occupant cannot traverse staff-only lift lobbies.
    const office=JSON.parse(readFileSync(new URL('../../../fixtures/plans/office-floor.json',import.meta.url),'utf8'));
    const elevatorRooms=new Set(load(office).vertical_links.filter(l=>l.type==='elevator').flatMap(l=>l.stops.map(s=>s.room)));
    office.rooms.forEach((r:{id:string;access?:string})=>{if(elevatorRooms.has(r.id))r.access='staff';});
    const access=createSim(load(office),config([{...actor('L00','L01',{always_lift:true,access:'public'}),entrance:'e-street',agenda:[{level:'L01',point:[15,8]}]}],42,1));
    finish(access);expect(access.warnings.some(w=>w.startsWith('W_NO_ROUTE actor 0'))).toBe(true);expect(boards(access)).toHaveLength(0);
  });

  it('vertical.choice_restore_deterministic',()=>{
    const make=()=>{
      const s=createSim(load(raw()),config([...Array.from({length:3},()=>actor('L0','L1',{impaired:true})),actor('L0','L1')],42,1));
      setClocks(s,{'A:L0':20,'B:L0':10});return s;
    };
    const a=finish(make()), b=finish(make());expect(b.log.bytes()).toEqual(a.log.bytes());expect(b.events).toEqual(a.events);
    expect(boards(a).map(e=>e.queue)).toEqual(expect.arrayContaining(['A:L0','B:L0']));
    expect(Array.from({length:a.log.count},(_,k)=>decodeFrame(a.log.frames,k,a.max_actors).actors.some(x=>x.state===STATE.stair)).some(Boolean)).toBe(true);
    for(const at of M.restore_s){const s=make();through(s,at);
      if(at===9)expect(s.actors[0].state).toBe(STATE.queued);
      if(at===10.5)expect(s.actors[0].state).toBe(STATE.riding);
      if(at===28)expect(s.actors[0].level).toBe(1);
      const k=s.keyframe();s.step(17);s.restore(k);finish(s);
      expect(s.log.bytes(),`frames at ${at}`).toEqual(a.log.bytes());expect(s.events,`events at ${at}`).toEqual(a.events);expect(s.snapshots).toEqual(a.snapshots);
      expect(s.accumulators).toEqual(a.accumulators);
    }
    // Fractional shares exercise the seeded draw, including both resulting modes.
    const choices=new Set<string>();
    for(const seed of [1,2,3,4,5,6,7,8]){
      const fresh=()=>{const s=createSim(load(raw()),config([actor()],seed,.5));setClocks(s,{'A:L0':20,'B:L0':10});return s;};
      const continuous=finish(fresh());
      for(const at of [0,.2,9,10.5,28]){
        const resumed=fresh();through(resumed,at);
        if(at===.2){const leg=resumed.actors[0].route?.legs.find(l=>l.kind==='stair'||l.kind==='elevator');expect(leg).toBeDefined();choices.add(leg!.kind);}
        const checkpoint=resumed.keyframe();resumed.step(17);resumed.restore(checkpoint);finish(resumed);
        expect(resumed.log.bytes(),`fractional frames seed ${seed} at ${at}`).toEqual(continuous.log.bytes());
        expect(resumed.events,`fractional events seed ${seed} at ${at}`).toEqual(continuous.events);
        // Keyframe contains all stream states: an extra choice draw is observable even if the route is unchanged.
        expect(new Uint8Array(resumed.keyframe()),`fractional final state/RNG seed ${seed} at ${at}`).toEqual(new Uint8Array(continuous.keyframe()));
      }
    }
    expect([...choices].sort()).toEqual(['elevator','stair']);
    expect(KEYFRAME_VERSION).toBe(7);const k=new Float64Array(a.keyframe());expect(k[0]).toBe(7);
    for(const v of [2,3,4,5,6]){const old=k.slice();old[0]=v;expect(()=>a.restore(old.buffer)).toThrow(`keyframe version ${v} ≠ 7`);}
  });
});
