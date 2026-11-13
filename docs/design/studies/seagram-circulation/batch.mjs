import {spawn} from 'node:child_process';
import fs from 'node:fs';
const dir=new URL('./',import.meta.url);
const jobs=[['baseline',4],['baseline',5],...['selective','both'].flatMap(name=>[1,2,3,4,5].map(seed=>[name,seed]))];
let next=0,done=0,failed=false;
async function lane(){while(next<jobs.length){const [name,seed]=jobs[next++];await new Promise((resolve,reject)=>{
  console.log(`Starting ${name} seed ${seed}`);
  const child=spawn(process.execPath,[new URL('run.mjs',dir).pathname.replace(/^\/([A-Z]:)/,'$1'),name,String(seed)],{stdio:['ignore','pipe','pipe'],windowsHide:true});
  const log=fs.createWriteStream(new URL(`${name}-${seed}.log`,dir));child.stdout.pipe(log);child.stderr.pipe(log);
  child.on('error',reject);child.on('exit',code=>{log.end();if(code){failed=true;reject(new Error(`${name}/${seed} exit ${code}`));}else{console.log(`Finished ${name} seed ${seed} (${++done}/${jobs.length})`);resolve();}});
});}}
await Promise.all([lane(),lane(),lane()]);if(failed)process.exitCode=1;
