import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const read=n=>JSON.parse(fs.readFileSync(new URL(n,import.meta.url),'utf8').replace(/^\uFEFF/,''));
const text=n=>fs.readFileSync(new URL(n,import.meta.url),'utf8');
const d=read('verdict-paired-data.json'),v=d.runs[0],held=r=>r.held.rooms.find(x=>x.room==='hold').s;
const differences=d.baseline.runs.map((r,i)=>held(v.model.runs[i])-held(r));
const mean=differences.reduce((a,b)=>a+b,0)/differences.length;
const sd=Math.sqrt(differences.reduce((a,b)=>a+(b-mean)**2,0)/(differences.length-1));
const ci=Math.tan(Math.PI*.475)*sd/Math.sqrt(2);
const statuses=new Map(v.comparison.statuses),s=statuses.get('held-hold');
assert.equal(differences.length,2);assert.equal(s.delta.mean,mean);assert.equal(s.delta.ci,ci);assert.equal(s.delta.n,2);
assert.equal(statuses.get('queue-d-pinch').variant,null);
assert(v.model.runs.every(r=>r.delays.find(x=>x.id==='d-pinch').delay_ps>0));
assert.deepEqual(d.baseline.records.map(r=>r.seed),[1,2]);
for(const r of v.model.records){const b=d.baseline.records.find(x=>x.seed===r.seed);assert(b);assert.equal(r.config.hash,b.config.hash);assert.equal(r.build_hash,b.build_hash);assert.equal(r.build_hash,'9e70ce2+dirty-8d10214a5d5c');assert.equal(r.plan.hash,v.key);assert.notEqual(r.plan.hash,b.plan.hash);assert.equal(r.duration_s,150);}
assert.equal(d.retained.key,v.key);assert.equal(d.retained.findingId,'queue-d-pinch');assert.deepEqual(d.retained.roomIds,['hold']);
assert.equal(text('verdict-kept-door.txt'),text('verdict-after-unkept-room.txt'));
assert.equal(text('verdict-original.txt'),text('verdict-original-reloaded.txt'));
const report=text('verdict-original-reloaded.txt');
for(const value of ['Decision: keep original. Area: hold.','tested alternative is preserved as evidence','(10, 4.35) → (10, 5.65)','−6.1 ± 0.0 person-min/day · 2 paired days','Not quantified; No paired estimate','source individual route flags','150 s per run','not calibrated real-world','Geometry checks do not establish code compliance'])assert(report.includes(value),value);
const reload=read('verdict-reload.json');assert(reload.scroll<=reload.width);assert.equal(reload.width,390);assert(reload.note.includes('verify the clear opening'));
const provenance=text('final-scripted-results.txt');
for(const value of ['100 explicitly supplied actor schedules','arrivals 0–9.9 s','0 supplied planned events','150 s observation window','population generator is bypassed','No crowding benefit has been estimated'])assert(provenance.includes(value),value);
assert(!provenance.includes('lunch taken 90'));assert(!provenance.includes('seated people'));
const manifests=['source-hashes.json','final-source-hashes.json','corrected-source-hashes.json','release-source-hashes.json','verdict-source-hashes.json'];
const changes=[];
for(let i=1;i<manifests.length;i++){const a=new Map(read(manifests[i-1]).map(x=>[x.path,x.hash]));changes.push({from:manifests[i-1],to:manifests[i],changed:read(manifests[i]).filter(x=>a.get(x.path)!==x.hash).map(x=>x.path)});}
const root=new URL('../../../../../',import.meta.url);
for(const entry of read('verdict-source-hashes.json')){const actual=crypto.createHash('sha256').update(fs.readFileSync(new URL(entry.path.replaceAll('\\','/'),root))).digest('hex').toUpperCase();assert.equal(actual,entry.hash,entry.path);}
assert(changes.every(x=>x.changed.every(p=>!p.startsWith('packages/sim-core/'))));
const result={build:v.model.records[0].build_hash,seeds:d.baseline.records.map(r=>r.seed),baselinePlan:d.baseline.records[0].plan.hash,variantPlan:v.key,config:v.model.records[0].config.hash,differencesSeconds:differences,meanSeconds:mean,ciSeconds:ci,meanPersonMinutes:mean/60,queueActualSeconds:v.model.runs.map(r=>r.delays.find(x=>x.id==='d-pinch').delay_ps),sourceChanges:changes,retainedDownloadByteEqual:true,reloadDownloadByteEqual:true,mobileOverflow:false};
fs.writeFileSync(new URL('verdict-audit.json',import.meta.url),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
