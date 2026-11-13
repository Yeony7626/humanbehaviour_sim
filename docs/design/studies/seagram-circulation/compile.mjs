import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
const dir=new URL('./',import.meta.url),outDir=new URL('../../mockups/seagram-circulation/',dir);
fs.mkdirSync(outDir,{recursive:true});
const read=file=>JSON.parse(fs.readFileSync(new URL(file,dir),'utf8'));
const names=['baseline','selective','both'],seeds=[1,2,3,4,5],room='L02-open-e-n';
const groups=names.map(name=>seeds.map(seed=>read(`${name}-${seed}.json`)));
const stat=xs=>{const mean=xs.reduce((a,b)=>a+b,0)/xs.length,sd=Math.sqrt(xs.reduce((a,b)=>a+(b-mean)**2,0)/(xs.length-1));return {n:xs.length,mean,ci:2.7764451051977987*sd/Math.sqrt(xs.length),values:xs};};
for(const runs of groups)for(let i=0;i<5;i++){
  const r=runs[i],b=groups[0][i];
  if(r.seed!==seeds[i]||r.build.sha!==b.build.sha||r.configHash!==b.configHash||r.population.hash!==b.population.hash)throw new Error('Mismatched paired run: '+r.name+'/'+r.seed);
  if(r.record.plan.hash!==r.planHash||r.record.build_hash!==r.build.sha)throw new Error('Invalid provenance');
}
const metric=(r,key)=>key==='northHeld'?r.rooms.find(s=>s.id===room).held_s/60:key==='northThrough'?r.rooms.find(s=>s.id===room).through:key==='floorHeld'?r.held.total_s/60:key==='moving'?r.rooms.find(s=>s.id===room).moving_s/60:key==='gridlock'?r.warnings.filter(w=>w.startsWith('W_GRIDLOCK')).length:r.arrived;
const metrics=['northHeld','northThrough','floorHeld','moving','gridlock','arrived'];
const baselineRooms=groups[0][0].rooms.filter(r=>r.tag==='open-plan').map(r=>({id:r.id,label:r.label,held:stat(groups[0].map(run=>run.rooms.find(s=>s.id===r.id).held_s/60)),through:stat(groups[0].map(run=>run.rooms.find(s=>s.id===r.id).through))}));
const fullReplay=names.map(name=>JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`${name}-replay.json.gz`,dir))).toString()));
const b=fullReplay[0].trajectory;
const northBins=groups[0][0].rooms.find(r=>r.id===room).bins;
const peakBin=northBins.indexOf(Math.max(...northBins));
let best=peakBin*900,score=-1;
for(let start=peakBin*900;start<=(peakBin+1)*900-180;start+=10){let n=0;for(let k=start;k<start+180;k++)for(let i=b.off[k];i<b.off[k+1];i++)if(b.st[i]===3&&b.x[i]>=38.696585&&b.x[i]<=55.804597&&b.y[i]>=43.200801&&b.y[i]<=55.640841)n++;if(n>score){score=n;best=start;}}
function frame(tr,t){
  const rows=new Map();let k=Math.min(tr.t.length-1,Math.floor(t));while(k>0&&tr.t[k]>t)k--;
  for(let i=tr.off[k];i<tr.off[k+1];i++)if(tr.lv[i]===0)rows.set(tr.id[i],[tr.id[i],+tr.x[i].toFixed(3),+tr.y[i].toFixed(3),tr.st[i]]);
  const d=tr.dwell;for(let i=0;i<d.n;i++)if(d.lv[i]===0&&d.t0[i]<=t&&d.t1[i]>=t&&!rows.has(d.id[i]))rows.set(d.id[i],[d.id[i],+d.x[i].toFixed(3),+d.y[i].toFixed(3),d.st[i]]);
  return [...rows.values()].sort((a,b)=>a[0]-b[0]);
}
function geometry(plan){
  const walls=[],seen=new Set();
  for(const r of plan.rooms)for(let i=0;i<r.polygon.length;i++){
    const a=r.polygon[i],b=r.polygon[(i+1)%r.polygon.length],length=Math.hypot(b[0]-a[0],b[1]-a[1]);if(length<.02)continue;
    const key=[a,b].map(p=>p.map(v=>v.toFixed(4)).join(',')).sort().join('|');if(seen.has(key))continue;seen.add(key);
    const ux=(b[0]-a[0])/length,uy=(b[1]-a[1])/length,gaps=[];
    for(const d of plan.doors){const t=d.segment.map(([x,y])=>[(x-a[0])*ux+(y-a[1])*uy,Math.abs((x-a[0])*-uy+(y-a[1])*ux)]);if(t[0][1]<.02&&t[1][1]<.02&&Math.max(t[0][0],t[1][0])>0&&Math.min(t[0][0],t[1][0])<length)gaps.push([Math.max(0,Math.min(t[0][0],t[1][0])),Math.min(length,Math.max(t[0][0],t[1][0]))]);}
    gaps.sort((a,b)=>a[0]-b[0]);let at=0;const add=(lo,hi)=>{if(hi-lo>.02)walls.push({a:[a[0]+ux*lo,a[1]+uy*lo],b:[a[0]+ux*hi,a[1]+uy*hi]});};for(const [lo,hi]of gaps){add(at,lo);at=Math.max(at,hi);}add(at,length);
  }
  return {rooms:plan.rooms.map(r=>({id:r.id,label:r.label,tag:r.tag,poly:r.polygon})),obstacles:plan.obstacles.map(o=>({id:o.id,poly:o.polygon})),targets:plan.targets.map(t=>({id:t.id,p:t.point,type:t.type})),doors:plan.doors.map(d=>({id:d.id,seg:d.segment})),walls};
}
const variantDefs=read('variants.json');
const cases=names.map((name,ci)=>{
  const runs=groups[ci],heat=new Map();for(const run of runs)for(const h of run.heat){const key=h.p.join(','),v=heat.get(key)||{p:h.p,moving_s:0,held_s:0};v.moving_s+=h.moving_s/5;v.held_s+=h.held_s/5;heat.set(key,v);}
  const summary=Object.fromEntries(metrics.map(key=>[key,stat(runs.map(r=>metric(r,key)))]));
  const difference=ci?Object.fromEntries(metrics.map(key=>[key,stat(runs.map((r,i)=>metric(r,key)-metric(groups[0][i],key)))])):null;
  const plan=read(`${name}.loaded.json`),def=variantDefs.find(v=>v.id===name);
  return {id:name,label:ci?def.label:'Existing arrangement',removedSeats:def?.removedSeats||0,removedTables:def?.tables||[],summary,difference,heat:[...heat.values()],geometry:geometry(plan),frames:Array.from({length:181},(_,i)=>frame(fullReplay[ci].trajectory,best+i)),runRecords:runs.map(r=>r.record),populationHashes:runs.map(r=>r.population.hash),warnings:runs.map(r=>({seed:r.seed,counts:r.warnings.reduce((a,w)=>{const k=w.split(' ')[0];a[k]=(a[k]||0)+1;return a;},{})}))};
});
const report={version:1,build:read('build.json'),configHash:groups[0][0].configHash,config:read('config.json'),seeds,paired:'identical generated populations and seed lists',scene:'arch540-a / office day; source packages/ui/src/app/scenes.ts',room,baselineRooms,clip:{seed:1,start_s:best,duration_s:180,sample_s:1,selection:'Within seed 1’s highest-held 15-minute north-room bin, select the 3-minute window with most queued samples in that room (ties: earliest). All options use the same clock window.'},cases,definitions:{held:'Person-minutes sampled in the production model’s density-blocked state, every 0.5 s. Not observed real-world wait time.',through:'Sampled visits entering a work area from one room and leaving to a different room without a sitting/standing sample, at 0.5 s cadence.',heat:'Five-seed mean person-minutes of movement or density-blocked time in 1 m² cells over 07:00–19:00.',uncertainty:'Mean ± Student-t 95% CI over five seeds. Differences use paired per-seed changes. These intervals do not include model error.',warning:'W_GRIDLOCK marks the model’s 30-second escape rule. Repeated events mean stop-time magnitudes are sensitive to geometry/grid representation; they are not calibrated predictions.',replay:'Recorded production trajectories for seed 1, sampled at 1 s; displayed positions rounded to 1 mm. Stationary intervals retained.'}};
fs.writeFileSync(new URL('results.json',outDir),JSON.stringify(report));
fs.writeFileSync(new URL('summary.json',dir),JSON.stringify({build:report.build,configHash:report.configHash,clip:report.clip,baselineRooms,cases:cases.map(({id,label,summary,difference,removedSeats})=>({id,label,summary,difference,removedSeats}))},null,2));
const digest=crypto.createHash('sha256').update(fs.readFileSync(new URL('results.json',outDir))).digest('hex');fs.writeFileSync(new URL('results.sha256',dir),digest+'\n');
console.log(JSON.stringify({hash:digest,clip:report.clip,cases:cases.map(c=>({id:c.id,held:c.summary.northHeld,delta:c.difference?.northHeld,through:c.summary.northThrough,gridlock:c.summary.gridlock,removedSeats:c.removedSeats}))}));
