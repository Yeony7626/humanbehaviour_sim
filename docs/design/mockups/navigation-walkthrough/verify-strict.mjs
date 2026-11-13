import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir=path.dirname(fileURLToPath(import.meta.url)),url='http://127.0.0.1:8772/docs/design/mockups/navigation-walkthrough/index.html?study=recorded#results';
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 for(const motion of ['no-preference','reduce']){
  const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:motion});await page.goto(url);await page.locator('[data-study-action="preview"]').click();
  const activate=async selector=>{await page.locator(selector).focus();await page.keyboard.press('Enter');await page.waitForTimeout(80)};
  const visibleFocus=async label=>{const f=await page.evaluate(()=>{const a=document.activeElement,b=a.getBoundingClientRect();return {tag:a.tagName,top:b.top,bottom:b.bottom,height:innerHeight}});assert(f.tag!=='BODY'&&f.top>=0&&f.bottom<=f.height,`${label}: focus outside viewport ${JSON.stringify(f)}`)};
  await page.evaluate(()=>{window.scrollCalls=[];const original=Element.prototype.scrollIntoView;Element.prototype.scrollIntoView=function(o){scrollCalls.push(o?.behavior);return original.call(this,o)}});
  await activate('[data-study-option="1"]');await activate('[data-study-action="test"]');await visibleFocus('Compare');await activate('[data-study-action="save"]');await visibleFocus('Keep option');await activate('[data-study-action="original"]');await visibleFocus('Keep original');
  await activate('[data-study-option="1"]');await activate('[data-study-action="undo"]');await visibleFocus('Undo');
  if(motion==='reduce')assert(await page.evaluate(()=>!scrollCalls.includes('smooth')),'Reduced motion must not request smooth scrolling');
  await page.locator('.sidebar [data-go="setup-plan"]').click();await page.locator('[data-go="setup-run"]').click();await activate('[data-action="run"]');await activate('[data-action="cancel"]');await visibleFocus('Cancel preview');
  await page.close();
 }
 const p=await browser.newPage({viewport:{width:390,height:844}});await p.goto(url);await p.getByRole('heading',{name:'Start with the north work area.'}).waitFor();
 const scale=await p.locator('.study-drawing .metric-scale text').evaluateAll(es=>es.map(e=>parseFloat(getComputedStyle(e).fontSize)*e.getScreenCTM().a));assert(scale.every(n=>n>=11.5),'Mobile scale labels must be readable screen-sized text: '+scale);
 assert(await p.locator('.study-drawing .metric-scale path').evaluate(e=>Math.abs(e.getBBox().width-5)<.001),'Scale still spans exactly 5 source metres');await p.screenshot({path:path.join(dir,'strict-mobile-scale.png'),fullPage:true});
 await p.locator('[data-study-action="preview"]').click();await p.locator('[data-study-option="1"]').focus();await p.keyboard.press('Enter');assert(await p.locator('[data-study-option="1"]').evaluate(e=>{const r=e.getBoundingClientRect();return e===document.activeElement&&r.top>=-1&&r.bottom<=innerHeight+1}),'Mobile keyboard option remains visible; no pointer-only auto-scroll');await p.locator('[data-study-action="back"]').click();
 await p.setViewportSize({width:1440,height:1000});await p.locator('[data-study-action="preview"]').click();await p.locator('[data-study-option="1"]').click();await p.locator('[data-study-action="back"]').click();await p.locator('.rank-row[data-study-room="L02-open-e-s"]').click();await p.locator('.topbar [data-go="report"]').click();
 assert(await p.locator('.review-summary h2').first().innerText()==='North work area','Untested north edit must never be attributed to later-selected south room');
 const ev=p.waitForEvent('download');await p.locator('[data-action="download"]').click();const download=await ev,text=await fs.readFile(await download.path(),'utf8');assert(text.includes('Selected area: North work area')&&text.includes('26.0'),'Untested export retains edited-area identity and baseline');assert(!text.includes('Selected area: South'),'No wrong-room edit attribution');await p.screenshot({path:path.join(dir,'strict-unkept-report.png'),fullPage:true});await p.close();
 console.log('PASS: visible keyboard focus compare/keep/original/undo/cancel in normal and reduced motion; readable 5m mobile scale; unkept edit stays bound to north area in report/download.');
}finally{await browser.close()}
