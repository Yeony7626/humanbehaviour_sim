import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const d=JSON.parse(await fs.readFile(new URL('two-day-data.json',import.meta.url)));const v=d.runs[0];
const held=r=>r.held.rooms.find(x=>x.room==='hold').s;
const differences=d.base.runs.map((r,i)=>held(v.model.runs[i])-held(r));
const mean=differences.reduce((a,b)=>a+b,0)/differences.length,sd=Math.sqrt(differences.reduce((a,b)=>a+(b-mean)**2,0)/(differences.length-1));
// Student t .975 quantile with df1 is analytically tan(pi*(.975-.5)).
const ci=Math.tan(Math.PI*.475)*sd/Math.sqrt(2),row=v.statuses.find(x=>x[0]==='held-hold')[1];
assert.equal(differences.length,2);assert.equal(row.delta.mean,mean);assert.equal(row.delta.ci,ci);assert.equal(row.delta.n,2);
for(const r of v.model.records){const b=d.base.records.find(x=>x.seed===r.seed);assert.ok(b);assert.equal(r.config.hash,b.config.hash);assert.equal(r.build_hash,b.build_hash);assert.equal(r.plan.hash,v.key);}
const result={differencesSeconds:differences,meanSeconds:mean,ciSeconds:ci,meanPersonMinutes:mean/60,ciPersonMinutes:ci/60,baseSeeds:d.base.records.map(r=>r.seed),plan:v.key,build:v.model.records[0].build_hash};await fs.writeFile(new URL('two-day-audit.json',import.meta.url),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
