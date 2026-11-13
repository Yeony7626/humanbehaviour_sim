import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const dir=new URL('./',import.meta.url),read=f=>JSON.parse(fs.readFileSync(new URL(f,dir),'utf8'));
const build=read('build.json');assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL('engine.mjs',dir))).digest('hex'),build.sha);
const base=read('baseline.plan.json'),data=JSON.parse(fs.readFileSync(new URL('../../mockups/seagram-circulation/results.json',dir),'utf8'));
for(const c of data.cases){
  const p=read(`${c.id}.plan.json`);for(const key of ['rooms','doors','entrances','vertical_links','service_points'])assert.deepEqual(p[key],base[key]);
  assert.deepEqual(p.targets.filter(t=>t.type==='desk'),base.targets.filter(t=>t.type==='desk'));
  for(let i=0;i<5;i++){
    const r=read(`${c.id}-${i+1}.json`),b=read(`baseline-${i+1}.json`);
    assert.equal(r.build.sha,build.sha);assert.equal(r.configHash,b.configHash);assert.equal(r.population.hash,b.population.hash);assert.equal(r.record.seed,i+1);
    assert(Math.abs(r.heat.reduce((a,h)=>a+h.held_s,0)-r.held.total_s)<1e-6);
    assert(Math.abs(r.rooms.reduce((a,h)=>a+h.held_s,0)-r.held.total_s)<1e-6);
    assert(!r.warnings.some(w=>w.startsWith('W_NO_ROUTE')));
    assert.equal(r.planHash,r.record.plan.hash);
  }
  assert.equal(c.frames.length,181);for(const frame of c.frames){const ids=new Set();for(const p of frame){assert(p.every(Number.isFinite));assert(!ids.has(p[0]));ids.add(p[0]);}}
  if(c.difference){const values=c.summary.northHeld.values.map((v,i)=>v-data.cases[0].summary.northHeld.values[i]);assert.deepEqual(values,c.difference.northHeld.values);}
}
console.log('PASS: 15 paired runs; frozen engine fingerprint; unchanged desks/structure; identical generated populations; conserved held-time totals; no no-route warnings; finite unique replay rows; paired differences.');
