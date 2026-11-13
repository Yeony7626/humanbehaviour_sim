import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const base=JSON.parse(await fs.readFile(new URL('baseline-data.json',import.meta.url))).model;
const comparisons=JSON.parse(await fs.readFile(new URL('comparisons-data.json',import.meta.url)));
const held=(m)=>m.runs[0].held.rooms.find(r=>r.room==='L02-open-e-n').s;
const output=[];
for(const r of comparisons.runs){const rec=r.model.records[0],b=base.records[0];assert.equal(rec.seed,b.seed);assert.equal(rec.config.hash,b.config.hash);assert.equal(rec.build_hash,b.build_hash);assert.equal(rec.plan.hash,r.key);const actual=held(r.model),delta=actual-held(base),row=r.comparison.statuses.find(x=>x[0]==='held-L02-open-e-n')[1];assert.equal(row.variant,actual);assert.equal(row.delta.mean,delta);assert.equal(row.delta.n,1);output.push({name:r.name,baseSeconds:held(base),optionSeconds:actual,deltaPersonMinutes:delta/60,build:rec.build_hash,plan:rec.plan.hash});}
const txt=await fs.readFile(new URL('walkway-kept-summary.txt',import.meta.url),'utf8');const removed=base.plan.obstacles.filter(o=>!comparisons.runs[1].plan.obstacles.some(x=>x.id===o.id));assert.equal(removed.length,6);for(const o of removed)assert.ok(txt.includes('['+o.id+']'));assert.ok(txt.includes('Check physical workstation provision'));assert.ok(txt.includes('Wednesday · 100%'));assert.ok(txt.includes('43200 s'));
await fs.writeFile(new URL('numerical-audit.json',import.meta.url),JSON.stringify(output,null,2));console.log('PASS: actual record identities, independent arithmetic, six source-ID receipt entries and applied scenario.');
