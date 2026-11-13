import {chromium} from '@playwright/test';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('.',import.meta.url)),url='http://127.0.0.1:8772/docs/design/mockups/navigation-walkthrough/index.html?study=recorded#results';
const b=await chromium.launch({channel:'chrome',headless:true}),observations=[];
const assert=(v,m)=>{if(!v)throw Error(m)};
async function tab(p,s){for(let i=0;i<160;i++){if(await p.locator(s).evaluate(e=>e===document.activeElement))return;await p.keyboard.press('Tab')}throw Error('Unreachable '+s)}
async function key(p,s){await tab(p,s);await p.evaluate(()=>window.scrollSamples=[]);await p.keyboard.press('Enter');await p.waitForTimeout(400);const o=await p.evaluate(()=>{const e=document.activeElement,r=e.getBoundingClientRect();return {tag:e.tagName,id:e.id,label:e.textContent.trim().slice(0,60),top:r.top,bottom:r.bottom,height:innerHeight,outline:getComputedStyle(e).outlineStyle,scroll:window.scrollSamples}});return o}
try{
for(const width of [1440,390])for(const reducedMotion of ['no-preference','reduce']){
const p=await b.newPage({viewport:{width,height:width===390?844:1000},reducedMotion});await p.goto(url);await p.locator('[data-study-action="preview"]').waitFor();await p.evaluate(()=>{window.scrollSamples=[];window.addEventListener('scroll',()=>window.scrollSamples.push({y:scrollY,t:performance.now()}))});
for(const s of ['[data-study-action="preview"]','[data-study-option="1"]','[data-study-action="test"]','[data-study-action="save"]','.retained-notice [data-go="report"]','[data-study-action="return-retained"]','[data-study-action="original"]','[data-study-option="1"]','[data-study-action="undo"]']){
const o=await key(p,s);observations.push({width,reducedMotion,action:s,...o});assert(o.tag!=='BODY'&&o.top>=-1&&o.bottom<=o.height+1,'Invisible focus '+JSON.stringify(observations.at(-1)));
if(s==='[data-study-action="save"]'){const r=await p.locator('.retained-notice').boundingBox();assert(r.y>=-1&&r.y+r.height<= (width===390?845:1001),'Receipt/actions not fully visible');}if(s==='[data-study-action="return-retained"]')assert(o.id==='comparison-title','Retained return misses comparison');if(s==='[data-study-action="save"]')await p.screenshot({path:dir+`visible-retain-${width}-${reducedMotion}.png`});
if(reducedMotion==='reduce')assert(o.scroll.length<=3,'Animated scroll series under reduce '+JSON.stringify(o.scroll));
}
await p.close();
}
const p=await b.newPage({viewport:{width:390,height:844}});await p.goto(url);await p.locator('[data-study-action="preview"]').click();await p.locator('[data-study-option="1"]').click();await p.locator('[data-study-action="back"]').click();await p.locator('.rank-row[data-study-room="L02-open-e-s"]').click();await p.locator('.topbar [data-go="report"]').click();const area=await p.locator('.review-summary h2').first().innerText();assert(area==='North work area','Wrong-area unkept report');await p.screenshot({path:dir+'unkept-area-mobile.png',fullPage:true});await p.close();
await fs.writeFile(dir+'adversarial.json',JSON.stringify({status:'PASS',observations,unkeptArea:area},null,2));console.log('PASS: 36 actual Tab/Enter actions across desktop/mobile and normal/reduced motion; every focused outcome inside viewport; reduced-motion at most three immediate scroll events per action; unkept report keeps north area.');
}catch(e){await fs.writeFile(dir+'adversarial.json',JSON.stringify({status:'FAIL',error:e.message,observations},null,2));throw e}finally{await b.close()}
