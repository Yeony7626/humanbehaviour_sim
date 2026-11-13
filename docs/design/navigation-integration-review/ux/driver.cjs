const { chromium } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');
const dir = __dirname;
(async()=>{
 const context=await chromium.launchPersistentContext(path.join(dir,'profile'),{channel:'chrome',headless:true,viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=context.pages()[0];
 await page.goto('http://127.0.0.1:5175');
 await fs.writeFile(path.join(dir,'ready.txt'),await page.locator('body').innerText());
 console.log('READY');
 let last='';
 setInterval(async()=>{try{
  const cmd=await fs.readFile(path.join(dir,'command.json'),'utf8');
  if(cmd===last)return;last=cmd;
  const {id,code}=JSON.parse(cmd);
  let result;
  try {result=await eval('(async()=>{'+code+'})()')}catch(e){result={error:e.stack}}
  await fs.writeFile(path.join(dir,'result.json'),JSON.stringify({id,result},null,2));
 }catch{}},200);
})();
