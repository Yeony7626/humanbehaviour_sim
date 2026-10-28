// Gate-author: spec §7.1 / §13 vertical correction. Only public core API; no production routing helpers duplicated.
// Amended (owner 2026-10-24, lift bank + stairs; correction to ca51906): interval_s is the whole-bank interval of a
// dispatch group (one arrival stream, cars in rotation, group clock finite on the due member and +Infinity on the others),
// and stair share 3+ floors = 0.05. Bank setups therefore set one finite clock per group (fixture meta.bank).
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createSim, loadPlan, decodeFrame, STATE, Q, KEYFRAME_VERSION, type Sim, type Plan, type ScriptedActor, type PartialRunConfig, type EventRecord } from '../src/index';

const fixture = JSON.parse(readFileSync(new URL('../../../fixtures/vertical-choice/four-level.json', import.meta.url), 'utf8'));
const M = fixture.meta;
const BANK = JSON.parse(readFileSync(new URL('../../../fixtures/vertical-choice/bank-three.json', import.meta.url), 'utf8'));
const TYPICAL = JSON.parse(readFileSync(new URL('../../../fixtures/vertical-choice/bank-typical.json', import.meta.url), 'utf8'));
const SEPARATE = JSON.parse(readFileSync(new URL('../../../fixtures/vertical-choice/bank-three-separate.json', import.meta.url), 'utf8'));
const load = (r: unknown): Plan => { const p=loadPlan(r);if(Array.isArray(p))throw new Error(JSON.stringify(p));return p; };
const raw = (ids=['A','B','stair']) => {const r=structuredClone(fixture);r.vertical_links=ids.flatMap(id=>r.vertical_links.filter((l:{id:string;type:string})=>id==='stair'?l.type==='stair':l.id===id));return r;};
/** Bank lines: A / B at the whole-bank interval of meta.bank (10 s); the single-link control keeps raw() (interval 1000). */
const banked = (ids=['A','B','stair']) => {const r=raw(ids);for(const l of r.vertical_links)if(l.id==='A'||l.id==='B')l.elevator.interval_s=M.bank.interval_s;return r;};
/** Two groups in one room: A stops on {L0, L1} only, B on {L0..L3} (meta.same_pass.note). */
const twoGroups = (ids=['A','B']) => {const r=banked(ids);const a=r.vertical_links.find((l:{id:string})=>l.id==='A');a.stops=a.stops.filter((x:{level:string})=>x.level==='L0'||x.level==='L1');return r;};
const BANK_CLOCKS:Record<string,number>={'A:L0':Infinity,'B:L0':M.bank.clocks['B:L0']};
const actor = (from='L0',to='L1',extra: Partial<ScriptedActor>&{always_lift?:boolean}={}): ScriptedActor => ({arrive_s:0,entrance:`e-${from}`,speed_mps:1.34,agenda:[{level:to,point:[3,5],dwell_s:1000}],depart:false,...extra});
const config = (actors: ScriptedActor[], seed=42, share?: number, bankRun=false, duration_s=45): PartialRunConfig => ({
  run:{seed,dt_s:M.dt_s,duration_s,walk_cell_m:.5,record_every_steps:1,snapshot_every_s:1,snapshot_offset_s:0},population:{actors},
  parameters:{speed:{free_sd_mps:0},stair:{free_sd_mps:0},...(bankRun?{elevator:{wait_factor:M.bank.wait_factor}}:{}),...(share===undefined?{}:{vertical:{stair_share:{up:{'1':share,'2':share,'3+':share},down:{'1':share,'2':share,'3+':share}}}})},
});
const finish = (s:Sim)=>{while(!s.done)s.step();return s;};
const through = (s:Sim,t:number)=>{while(s.t<t-1e-8&&!s.done)s.step();};
const boards = (s:Sim)=>s.events.filter((e): e is Extract<EventRecord,{kind:'queue'}>=>e.kind==='queue'&&/^(A|B|C|other-origin|other-destination|skip):/.test(e.queue));
const setClocks=(s:Sim,arrivals:Record<string,number>)=>{s.movement.elev.next.fill(1000);s.movement.elev.stops.forEach((stop,i)=>{if(arrivals[stop.key]!==undefined)s.movement.elev.next[i]=arrivals[stop.key];});};
function bank(ids=['A','B'], clocks:Record<string,number>=BANK_CLOCKS, count=3, build=banked, duration_s=45){
  const s=createSim(load(build(ids)),config(Array.from({length:count},()=>actor('L0','L1',{impaired:true})),42,undefined,true,duration_s));
  setClocks(s,clocks);through(s,8);
  expect(s.actors.every(a=>a.q_kind===Q.elevator),'fixture precondition: all riders queued by 8 s').toBe(true);
  // Hand fixture specifies simultaneous joins; keep routes/locations from the real simulation.
  s.actors.forEach(a=>{a.q_join=0;});return s;
}
/** Group car arrivals read from the exposed clocks: a member whose clock was due at this pass and changed arrived then. With
 * `one`, also checks the §7.1 state: exactly one finite clock in the tracked group (the due member, +Infinity on the others). */
function track(s:Sim,keys:string[],one=true){
  const idx=keys.map(k=>s.movement.elev.stops.findIndex(st=>st.key===k)), log:[string,number][]=[];
  expect(idx.every(i=>i>=0),'tracked stops exist').toBe(true);
  const to=(t:number)=>{while(s.t<t-1e-8&&!s.done){
    const before=idx.map(i=>s.movement.elev.next[i]);s.step();
    idx.forEach((i,j)=>{const b=before[j];if(b<=s.t+s.config.run.dt_s/2&&s.movement.elev.next[i]!==b)log.push([keys[j].split(':')[0],b]);});
    if(one)expect(idx.filter(i=>Number.isFinite(s.movement.elev.next[i])).length,`one finite group clock at ${s.t}`).toBe(1);
  }};
  return {log,to};
}
/** Poisson arrival times (exponential gaps, 0.1 s resolution) from a fixed test-side generator (mulberry32): input, not behaviour. */
function poisson(n:number,meanGap:number,seed:number){let x=seed>>>0,t=0;const out:number[]=[];
  const u=()=>{x=(x+0x6D2B79F5)>>>0;let z=x;z=Math.imul(z^(z>>>15),z|1);z^=z+Math.imul(z^(z>>>7),z|61);return((z^(z>>>14))>>>0)/4294967296;};
  for(let i=0;i<n;i++){t+=-meanGap*Math.log(1-u());out.push(Math.round(t*10)/10);}return out;}
const digest=(x:Uint8Array|string)=>createHash('sha256').update(x).digest('hex');
const mode=(p:Plan,seed:number,from:string,to:string,share?:number)=>{
  const s=createSim(p,config([actor(from,to)],seed,share));s.step(2);
  const leg=s.actors[0].route?.legs.find(l=>l.kind==='stair'||l.kind==='elevator');
  expect(leg,`seed ${seed} ${from}→${to}: a committed vertical route`).toBeDefined();return leg!.kind;
};

describe('P6 vertical choice correction',()=>{
  it('vertical.bank_first_available_capacity_fifo',()=>{
    // meta.bank: one dispatch group A/B, whole-bank interval 10 s, fixed headways; group clock on B at 10 s, A +Infinity.
    const dt=M.dt_s;
    for(const ids of [['A','B'],['B','A']]){
      const s=bank(ids,BANK_CLOCKS,3,banked,60), c=track(s,['A:L0','B:L0']);
      c.to(9.9);expect(boards(s),`${ids}: no boarding before the first group arrival`).toHaveLength(0);c.to(10);
      expect(boards(s).map(e=>[e.actor,e.queue]),`${ids}: B boards ids 0, 1 (capacity 2)`).toEqual([[0,'B:L0'],[1,'B:L0']]);
      for(const e of boards(s))expect(Math.abs(e.t_served-10),'B boards within one dt of 10 s').toBeLessThanOrEqual(dt+1e-9);
      c.to(19.9);expect(boards(s),`${ids}: id 2 is not boarded before the next group arrival`).toHaveLength(2);expect(s.actors[2].q_join).toBe(0);
      c.to(20);
      expect(boards(s).map(e=>[e.actor,e.queue]),`${ids}: A boards id 2 (capacity 1) at the next group arrival`).toEqual([[0,'B:L0'],[1,'B:L0'],[2,'A:L0']]);
      expect(Math.abs(boards(s)[2].t_served-20),'A boards within one dt of 20 s').toBeLessThanOrEqual(dt+1e-9);
      const counts=boards(s).reduce((o:Record<string,number>,e)=>(o[e.queue]=(o[e.queue]??0)+1,o),{});expect(counts).toEqual({'B:L0':2,'A:L0':1});
      c.to(55);
      // Subsequent group arrivals alternate B, A, B ... every 10 s; each car's mean spacing is 2 x 10 = 20 s.
      expect(c.log.map(([k])=>k),`${ids}: rotation`).toEqual(M.bank.arrivals.map(([k]:[string,number])=>k));
      c.log.forEach(([,t],i)=>expect(Math.abs(t-M.bank.arrivals[i][1]),`${ids}: arrival ${i} at ${t}`).toBeLessThanOrEqual(1e-6));
      for(const car of ['A','B']){const ts=c.log.filter(([k])=>k===car).map(([,t])=>t);expect(Math.abs((ts.at(-1)!-ts[0])/(ts.length-1)-M.bank.car_spacing_s),`${ids}: ${car} spacing`).toBeLessThanOrEqual(1e-6);}
    }
    // Two groups in one room (A serves {L0, L1}, B {L0..L3}), both due in one dt, B scheduled earlier: B wins over plan order.
    const samePass=bank(['A','B'],{'A:L0':M.same_pass.A,'B:L0':M.same_pass.B},3,twoGroups);through(samePass,M.same_pass.world_pass);
    expect(boards(samePass).map(e=>[e.actor,e.queue])).toEqual([[0,'B:L0'],[1,'B:L0'],[2,'A:L0']]);
    // Exact arrival ties use plan order.
    for(const ids of [['A','B'],['B','A']]){
      const ties=bank(ids,{'A:L0':10,'B:L0':10},3,twoGroups);through(ties,10);
      expect(boards(ties)[0].queue).toBe(`${ids[0]}:L0`);
    }
  });

  it('vertical.bank_wait_is_bank_interval',{timeout:1_200_000},()=>{
    const B=BANK.meta.bank, H=B.interval_s, keys=['A:L0','B:L0','C:L0'];
    const run=(raw:unknown,entrances:string[])=>{
      const actors=poisson(B.riders,B.rider_mean_gap_s,B.seed).map((t,i):ScriptedActor=>({arrive_s:t,entrance:entrances[i%entrances.length],speed_mps:1.34,
        // Riders leave again (down by the L1 group, not measured) so the run stays small; only L0 boardings are measured.
        agenda:[{level:'L1',point:[10+2*(i%10),10+2*Math.floor((i%50)/10)],dwell_s:1}],depart:true}));
      const s=createSim(load(raw),{run:{seed:B.seed,dt_s:BANK.meta.dt_s,duration_s:Math.ceil(actors.at(-1)!.arrive_s)+120,walk_cell_m:.5,record_every_steps:600,snapshot_every_s:3600,snapshot_offset_s:0},
        population:{actors},parameters:{speed:{free_sd_mps:0}}});
      const c=track(s,keys,false);c.to(Infinity);
      const q=s.events.filter((e): e is Extract<EventRecord,{kind:'queue'}>=>e.kind==='queue'&&keys.includes(e.queue));
      expect(q.length,'every rider boarded once').toBe(B.riders);
      // Below capacity: no rider waits longer than the longest headway H x (1 + 0.5477) (+ one dt), i.e. no car was missed.
      expect(Math.max(...q.map(e=>e.t_served-e.t_join)),'below capacity: no missed car').toBeLessThanOrEqual(H*(1+Math.sqrt(3*(2*0.55-1)))+BANK.meta.dt_s+1e-9);
      return {q,arrivals:c.log};
    };
    const mean=(xs:number[])=>xs.reduce((a,b)=>a+b,0)/xs.length;
    const wait=(q:{t_served:number;t_join:number}[])=>mean(q.map(e=>e.t_served-e.t_join));
    // One three-car group at the whole-bank interval 20 s: mean wait 0.55 x 20 = 11 s (meta.bank.hand).
    const g=run(BANK,['e-L0']);
    expect(Math.abs(wait(g.q)/H-0.55),`bank mean wait ${wait(g.q).toFixed(3)} s`).toBeLessThanOrEqual(0.025);
    for(const car of ['A','B','C']){
      const share=g.q.filter(e=>e.queue===car+':L0').length/g.q.length;
      expect(Math.abs(share-1/3),`${car} boarded share ${share.toFixed(4)}`).toBeLessThanOrEqual(0.03);
      const ts=g.arrivals.filter(([k])=>k===car).map(([,t])=>t), spacing=(ts.at(-1)!-ts[0])/(ts.length-1);
      expect(Math.abs(spacing-3*H)/(3*H),`${car} mean arrival spacing ${spacing.toFixed(2)} s`).toBeLessThanOrEqual(0.10);
    }
    // Control: the same three links in three separate rooms are three one-car groups, each 0.55 x 20 s.
    const sep=run(SEPARATE,SEPARATE.meta.entrances);
    for(const car of ['A','B','C']){const w=wait(sep.q.filter(e=>e.queue===car+':L0'));
      expect(Math.abs(w/H-0.55),`separate room ${car}: mean wait ${w.toFixed(3)} s`).toBeLessThanOrEqual(0.025);}
    // Typical-floor control (meta.typical): two-car group A/B on L1, one elevator entrance per car, fixed 20 s headways.
    const T=TYPICAL.meta;
    const ty=createSim(load(TYPICAL),{run:{seed:42,dt_s:BANK.meta.dt_s,duration_s:80,walk_cell_m:.5,record_every_steps:1,snapshot_every_s:1,snapshot_offset_s:0},
      population:{actors:Array.from({length:6},(_,i):ScriptedActor=>({arrive_s:0,entrance:i%2===0?'eB-L1':'eA-L1',speed_mps:1.34,agenda:[{level:'L1',point:[12+2*i,10],dwell_s:1000}],depart:false}))},
      parameters:{speed:{free_sd_mps:0},elevator:{wait_factor:T.wait_factor}}});
    setClocks(ty,{'A:L1':T.clocks['A:L1'],'B:L1':Infinity});
    for(const [at,ids] of Object.entries<number[]>(T.released_after).sort((a,b)=>Number(a[0])-Number(b[0]))){
      through(ty,Number(at));
      const released=ty.actors.filter(a=>a.state!==STATE.inactive||a.q_kind===Q.riding).map(a=>a.id);
      expect(released,`typical floor: released by ${at} s`).toEqual(ids);
    }
  });

  it('vertical.bank_destination_and_lobby_isolation',()=>{
    const ids=['A','B','other-origin','skip','other-destination'];
    const s=bank(ids,{'other-origin:L0':9,'skip:L0':9,'other-destination:L0':9,...BANK_CLOCKS}); // A/B one group: B 10 s, A 20 s (meta.bank)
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
    const S=M.shares, cases:[string,string,number][]=[['L0','L1',S.up1],['L0','L2',S.up2],['L0','L3',S.up3],['L3','L2',S.down1],['L3','L1',S.down2],['L3','L0',S.down3]];
    for(const [from,to,share] of cases){let stairs=0;
      for(let seed=1;seed<=400;seed++){const m=mode(p,seed,from,to);stairs+=Number(m==='stair');expect(mode(reordered,seed,from,to),`${from}→${to} seed ${seed}: order invariant`).toBe(m);}
      const three=from==='L0'&&to==='L3'||from==='L3'&&to==='L0';
      // 3+ floors: 0.05 +- 0.03 and at least one stair choice (owner 2026-10-24, lift bank + stairs; correction to ca51906: was 0 exactly).
      if(three)expect(stairs,`${from}→${to}: at least one stair choice`).toBeGreaterThanOrEqual(1);
      expect(Math.abs(stairs/400-share),`${from}→${to}: ${stairs}/400`).toBeLessThanOrEqual(three?M.sampling.absolute_tolerance_3plus:M.sampling.absolute_tolerance);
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
      const s=createSim(load(banked()),config([...Array.from({length:3},()=>actor('L0','L1',{impaired:true})),actor('L0','L1')],42,1,true));
      setClocks(s,BANK_CLOCKS);return s; // A/B one group: B 10 s, A 20 s (meta.bank)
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
      const fresh=()=>{const s=createSim(load(banked()),config([actor()],seed,.5,true));setClocks(s,BANK_CLOCKS);return s;};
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

  // Gate-author amendment B (owner 2026-10-27, keyframe option A; spec §3.2, §12, §13): the keyframe alone must carry the
  // vertical state (route mode, boarded car, bank clocks, choice stream). The new Sim gets no setClocks: the clocks come from
  // the keyframe. Only post-keyframe output is compared, because the log history is not in a keyframe (§3.2).
  it('vertical.choice_restore_fresh_object',{timeout:600_000},()=>{
    const AT=[0.2,9,10.5,28];
    const plan=load(banked());
    const make=(seed:number,share:number)=>createSim(plan,config([actor()],seed,share,true));
    const source=(seed:number,share:number)=>{const s=make(seed,share);setClocks(s,BANK_CLOCKS);return s;}; // B 10 s, A +Infinity (meta.bank)
    const modes:Record<string,Set<string>>={'0.5':new Set(),'0':new Set()};let ridingB=0;
    for(const share of [0.5,0])for(const seed of [1,2,3,4,5,6,7,8]){
      const a=finish(source(seed,share));
      const ak=new Uint8Array(a.keyframe()), bytesA=a.log.bytes(), fb=a.frame_stride*Float32Array.BYTES_PER_ELEMENT;
      for(const at of AT){
        const tag=`share ${share} seed ${seed} keyframe ${at} s`;
        const x=source(seed,share);through(x,at);
        if(at===.2){const leg=x.actors[0].route?.legs.find(l=>l.kind==='stair'||l.kind==='elevator');expect(leg,`${tag}: committed vertical route`).toBeDefined();modes[String(share)].add(leg!.kind);}
        if(at===10.5&&x.actors[0].state===STATE.riding&&boards(x).some(e=>e.queue==='B:L0'))ridingB++;
        const kf=x.keyframe(), k=new Float64Array(kf.slice(0));
        const kFrames=k[2], kEvents=k[3], kSnaps=k[4];
        const y=make(seed,share);
        expect(y,`${tag}: a new Sim object`).not.toBe(x);
        y.restore(kf);finish(y);
        expect(y.log.count,`${tag}: frame count after restore`).toBe(a.log.count-kFrames);
        expect(Buffer.compare(Buffer.from(y.log.bytes()),Buffer.from(bytesA.subarray(kFrames*fb))),`${tag}: frames from k.frames`).toBe(0);
        expect(y.events.slice(kEvents),`${tag}: events after the cursor`).toEqual(a.events.slice(kEvents));
        expect(y.snapshots.slice(kSnaps),`${tag}: snapshots after the cursor`).toEqual(a.snapshots.slice(kSnaps));
        expect(y.accumulators,`${tag}: accumulators`).toEqual(a.accumulators);
        const yk=new Uint8Array(y.keyframe()), hdr=2*Float64Array.BYTES_PER_ELEMENT, end=3*Float64Array.BYTES_PER_ELEMENT;
        expect(yk.length,`${tag}: final keyframe length`).toBe(ak.length);
        // header[2] (frame count) ignored: bytes [16, 24) of the Float64 header.
        expect(Buffer.compare(Buffer.from(yk.subarray(0,hdr)),Buffer.from(ak.subarray(0,hdr))),`${tag}: final keyframe header[0..1]`).toBe(0);
        expect(Buffer.compare(Buffer.from(yk.subarray(end)),Buffer.from(ak.subarray(end))),`${tag}: final keyframe bytes after header[2]`).toBe(0);
      }
    }
    // Coverage preconditions: share 0.5 draws both modes across seeds 1–8; share 0 is always the lift; some 10.5 s keyframes
    // are taken while riding B, the non-first-listed car, so the boarded-car identity must survive the fresh restore.
    expect([...modes['0.5']].sort(),'share 0.5: both modes').toEqual(['elevator','stair']);
    expect([...modes['0']],'share 0: lift only').toEqual(['elevator']);
    expect(ridingB,'keyframes at 10.5 s riding car B').toBeGreaterThan(0);
  });
});
