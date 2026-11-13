import { chromium } from '../../../../../node_modules/@playwright/test/index.mjs';
import fs from 'node:fs/promises';
import readline from 'node:readline';
const out=new URL('./',import.meta.url);
const ctx=await chromium.launchPersistentContext(new URL('../profile2',out).pathname.replace(/^\//,''),{channel:'chrome',headless:true,viewport:{width:1440,height:1000}});
const page=ctx.pages()[0];const errors=[];ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));page.on('pageerror',e=>errors.push(e.message));
console.log('READY');const rl=readline.createInterface({input:process.stdin});
for await(const cmd of rl){try{await fs.appendFile(new URL('commands.log',out),cmd+'\n');console.log(JSON.stringify(await eval('(async()=>{'+cmd+'})()')));}catch(e){console.log('ERROR '+e.stack)}}
