// Read-only analysis harness. Uses a frozen production engine; changes no model behaviour.
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as core from './engine.mjs';
const dir=new URL('./',import.meta.url),name=process.argv[2]||'baseline',seed=Number(process.argv[3]||1);
const source=JSON.parse(fs.readFileSync(new URL(`${name}.plan.json`,dir),'utf8'));
const plan=core.loadPlan(source);if(Array.isArray(plan))throw new Error(JSON.stringify(plan));
const build=JSON.parse(fs.readFileSync(new URL('build.json',dir),'utf8'));
const cfg=core.defaultConfig('office');cfg.run.seed=seed;cfg.run.headless=true;
// Match packages/ui/src/app/scenes.ts arch540-a: DAY + BUSY_OFFICE.
cfg.run.walk_cell_m=.25;cfg.run.snapshot_every_s=900;cfg.run.snapshot_offset_s=450;
cfg.occupancy.k_meas={default:1,peak:1};
const config=core.resolveConfig(cfg);
const pop=core.populationHash(plan,config);
const sim=core.createSim(plan,config,{build_hash:build.sha,run_id:`seagram-circulation-${name}-${seed}`,engine:'V8 / Node '+process.versions.node});
const interval=config.run.record_every_steps*config.run.dt_s;
const held=new core.HeldRecorder(sim.levels,sim.max_actors,config.run.duration_s,interval);
const traj=seed===1?new core.TrajectoryRecorder(sim.max_actors):null;
const spaces=plan.rooms.map(r=>({id:r.id,label:r.label,tag:r.tag,polygon:r.polygon,level:r.level,held_s:0,moving_s:0,nonanchor_moving_s:0,entries:0,through:0,through_people:new Set(),bins:new Float64Array(48)}));
const spatial=core.buildSpatial(plan,{walk_cell_m:config.run.walk_cell_m});
const visits=new Map(),heat=new Map(),arrival=new Set();
let pur=new Uint8Array(sim.max_actors),lastProgress=-1;
const locate=a=>{const g=spatial.grids[a.level];if(!g)return -1;const c=core.cellOf(g,[a.x,a.y]);return c>=0?g.room[c]:-1;};
const start=performance.now();
console.log(JSON.stringify({name,seed,start:true,actors:sim.actors.length,configHash:core.configHash(config),population:pop.hash,planHash:core.hashOf(plan)}));
while(!sim.done){
  const n=sim.steps;sim.step();
  if(n%config.run.record_every_steps===0){
    held.observe(sim.t,sim.actors);if(traj){pur=sim.purposes(pur);traj.observe(sim.t,sim.actors,pur);}
    for(const a of sim.actors){
      const ri=a.state!==0&&Number.isFinite(a.x)?locate(a):-1;
      if(ri>=0)arrival.add(a.id);
      const prev=visits.get(a.id);
      if(prev?.room!==ri){
        if(prev&&prev.room>=0&&prev.from>=0&&ri>=0&&ri!==prev.from&&!prev.dwelled){const s=spaces[prev.room];s.through++;s.through_people.add(a.id);}
        if(ri>=0)spaces[ri].entries++;
        visits.set(a.id,{room:ri,from:prev?.room??-1,dwelled:false});
      }
      if(ri<0)continue;
      const s=spaces[ri],v=visits.get(a.id);if(a.state===6||a.state===7)v.dwelled=true;
      const blocked=a.state===core.STATE.queued&&a.q_kind===core.Q.blocked;
      if(blocked){s.held_s+=interval;s.bins[Math.min(47,Math.floor(sim.t/900))]+=interval;}
      if(a.state===core.STATE.moving){s.moving_s+=interval;if(a.script.anchor!==s.id)s.nonanchor_moving_s+=interval;}
      if(a.state===core.STATE.moving||blocked){const key=`${a.level},${Math.floor(a.x)},${Math.floor(a.y)}`;const h=heat.get(key)||{moving_s:0,held_s:0};h.moving_s+=(a.state===core.STATE.moving?interval:0);h.held_s+=blocked?interval:0;heat.set(key,h);}
    }
  }
  const progress=Math.floor(sim.t/7200);if(progress!==lastProgress){lastProgress=progress;console.log(JSON.stringify({name,seed,hour:7+Math.round(sim.t/3600),wall_s:Math.round((performance.now()-start)/1000)}));}
}
const record=sim.runRecord();
const out={name,seed,build,planHash:core.hashOf(plan),configHash:core.configHash(config),population:pop,record,arrived:arrival.size,actors:sim.actors.length,warnings:sim.warnings,rooms:spaces.map(({through_people,bins,...s})=>({...s,through_people:through_people.size,bins:[...bins]})),heat:[...heat].map(([k,v])=>({p:k.split(',').map(Number),...v})),held: {total_s:held.result().actor.reduce((a,b)=>a+b,0),bins:[...held.result().bins]},wall_s:(performance.now()-start)/1000};
fs.writeFileSync(new URL(`${name}-${seed}.json`,dir),JSON.stringify(out));
if(traj){const result=traj.result();const json=JSON.stringify({trajectory:result,actors:sim.actors.map(a=>({id:a.id,anchor:a.script.anchor,role:a.script.role})),events:sim.events.filter(e=>e.kind==='door_crossing'||e.kind==='dwell'),levels:sim.levels},(_k,v)=>ArrayBuffer.isView(v)?Array.from(v):v);fs.writeFileSync(new URL(`${name}-replay.json.gz`,dir),zlib.gzipSync(json));}
if(seed===1){fs.writeFileSync(new URL(`${name}.loaded.json`,dir),JSON.stringify(plan));fs.writeFileSync(new URL('config.json',dir),JSON.stringify(config,null,2));}
console.log(JSON.stringify({done:true,name,seed,wall_s:out.wall_s,held_min:out.held.total_s/60,work:out.rooms.filter(r=>r.tag==='open-plan').map(r=>({id:r.id,held_min:r.held_s/60,through:r.through}))}));
