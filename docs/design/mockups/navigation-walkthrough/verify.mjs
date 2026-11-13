import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const folder=path.dirname(fileURLToPath(import.meta.url));
const browser=await chromium.launch({headless:true,channel:'chrome'});
const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const assert=(condition,message)=>{if(!condition)throw new Error(message)};
try{
await page.goto('http://127.0.0.1:8772/docs/design/mockups/navigation-walkthrough/index.html');await page.getByRole('button',{name:'Open your plan',exact:true}).waitFor();await page.screenshot({path:path.join(folder,'entry.png')});
await page.getByRole('button',{name:'Open your plan',exact:true}).click();await page.getByRole('button',{name:'PDF drawing Review a page, its scale, rooms and doors.'}).click();
assert(await page.getByRole('button',{name:'Next: people & day'}).isDisabled(),'Review confirmation should gate next step');
await page.getByLabel('I’ve reviewed the example model.').focus();await page.keyboard.press('Space');assert(await page.locator('#confirm').evaluate(el=>el===document.activeElement),'Review checkbox retains keyboard focus');
await page.getByRole('button',{name:'Select Copy / Pantry',exact:true}).click();
assert(await page.getByRole('button',{name:'Select Copy / Pantry',exact:true}).evaluate(el=>getComputedStyle(el).outlineStyle==='none'&&getComputedStyle(el).vectorEffect==='non-scaling-stroke'),'Focused plan room uses scale-safe border, not browser outline');
await page.screenshot({path:path.join(folder,'setup.png')});
await page.getByRole('button',{name:'Next: people & day'}).focus();await page.keyboard.press('Enter');await page.locator('[data-setting="attendance"]').focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');assert(await page.locator('[data-setting="attendance"]').evaluate(el=>el===document.activeElement),'Attendance retains keyboard focus');
await page.getByRole('button',{name:'Next: review & run'}).click();await page.getByRole('button',{name:'Preview run & results'}).click();await page.getByRole('heading',{name:'Start with the north work area.'}).waitFor();
await page.screenshot({path:path.join(folder,'results.png')});
await page.getByRole('button',{name:'Maps & replay Layout preview only'}).click();assert(await page.locator('.room-name').innerText()==='Copy / Pantry','Placeholder map retains setup room');
await page.getByRole('button',{name:'Return to recorded results',exact:true}).click();assert(await page.locator('.study-reading h2').innerText()==='North work area','Recorded study retains its selected area');
await page.goBack();await page.getByRole('heading',{name:'Maps & replay preview'}).waitFor();
await page.getByRole('button',{name:'Plan & setup Prepare the model'}).click();await page.getByRole('button',{name:'3 · People & day'}).click();await page.locator('[data-setting="weekday"]').selectOption('Friday');assert(await page.getByText('Setup draft changed. The recorded study remains Wednesday, 100% attendance and five days.').count()>0,'Changed settings notice');
await page.getByRole('button',{name:'4 · Run'}).click();await page.getByRole('button',{name:'Preview run & results'}).click();await page.getByRole('button',{name:'Cancel preview'}).click();assert(await page.getByRole('button',{name:'Preview run & results'}).isVisible(),'Cancel restores review');
await page.getByRole('button',{name:'Results Understand the findings'}).click();
await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>!document.querySelector('.toast'));await page.screenshot({path:path.join(folder,'mobile-results.png'),fullPage:true});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No mobile horizontal page overflow');assert(await page.locator('.sidebar nav').evaluate(el=>el.scrollWidth===el.clientWidth),'All four navigation labels fit without scrolling');
await page.getByRole('button',{name:'Restart walkthrough'}).click();await page.screenshot({path:path.join(folder,'mobile-entry.png'),fullPage:true});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No entry horizontal overflow');
assert(errors.length===0,errors.join('\n'));console.log('PASS: entry, source, review gate, setup changes, run, room continuity, browser Back, changed-settings notice, cancellation, restart, mobile widths; zero page errors.');
}finally{await browser.close()}
