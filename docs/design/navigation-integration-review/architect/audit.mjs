import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const base=JSON.parse(await fs.readFile(new URL('baseline-data.json',import.meta.url)));const cmp=JSON.parse(await fs.readFile(new URL('comparisons-data.json',import.meta.url)));
const results=[];const b=base.runs[0].held.rooms.find(x=>x.room==='L02-open-e-n').s;
assert.equal(b,1380.5);assert.equal(base.runs[0].arrived_distinct,92);
results.push({test:'Baseline arithmetic',held_s:b,person_min:b/60,per_arrived_s:b/92});
for(const r of cmp.runs){assert.equal(r.state.phase,'done');const rec=r.model.records[0];assert.equal(rec.seed,base.records[0].seed);assert.equal(rec.config.hash,base.records[0].config.hash);assert.equal(rec.build_hash,base.records[0].build_hash);assert.equal(rec.plan.hash,r.key);const v=r.model.runs[0].held.rooms.find(x=>x.room==='L02-open-e-n').s;const row=r.comparison.statuses.find(x=>x[0]==='held-L02-open-e-n')[1];assert.equal(row.variant,v);assert.equal(row.delta.mean,v-b);assert.equal(row.delta.n,1);results.push({test:r.name,held_s:v,person_min:v/60,delta_person_min:(v-b)/60,seed:rec.seed,plan:rec.plan.hash,config:rec.config.hash,build:rec.build_hash,rooms:r.plan.rooms.length,obstacles:r.plan.obstacles.length,deskTargets:r.plan.targets.filter(x=>x.type==='desk').length});}
assert.equal(await fs.readFile(new URL('screen-kept-summary.txt',import.meta.url),'utf8'),await fs.readFile(new URL('after-unkept-walkway-summary.txt',import.meta.url),'utf8'));
results.push({test:'Unkept preview leaves downloaded retained summary byte-identical',pass:true});
await fs.writeFile(new URL('numerical-audit.json',import.meta.url),JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2));
