import { chromium, expect } from '../../../../node_modules/@playwright/test/index.mjs';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const output = new URL('../../../../output/navigation-integration/', import.meta.url);
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
try {
await page.goto('http://127.0.0.1:5175/?scene=arch540-a&seeds=1&panel=change');
await page.locator('.suggested-changes').waitFor({timeout:60000});
await page.waitForFunction(()=>window.__set?.state.phase==='done' && window.__session?.state.phase==='done',{},{timeout:300000});
const select=page.getByLabel('Finding',{exact:true});
await select.waitFor({timeout:30000});
await expect(page.locator('.suggested-cards>button').nth(1)).toBeVisible({timeout:30000});
let found=false;
for(const value of await select.locator('option').evaluateAll(els=>els.map(el=>el.value))) {
  await select.selectOption(value);
  if(await page.locator('.suggested-cards>button').count()>1) {found=true;break;}
}
console.log('LIVE SUGGESTION '+found);
if(!found) throw new Error('No live validated candidate on ARCH540 fixture. '+await page.locator('.suggested-changes').innerText());
await page.locator('.suggested-cards>button').nth(1).click();
const test=page.getByRole('button',{name:'Test original vs option',exact:true});
await expect(test).toBeEnabled({timeout:60000}); await test.focus(); await page.keyboard.press('Enter');
console.log('STARTED REAL COMPARISON');
await expect(page.getByRole('button',{name:'Keep tested option',exact:true})).toBeEnabled({timeout:300000});
await page.getByRole('button',{name:'Keep tested option',exact:true}).click();
await expect(page.getByRole('complementary',{name:'Retained decision'})).toContainText('Tested option retained');
await page.screenshot({path:fileURLToPath(new URL('live-comparison-desktop.png',output)),fullPage:true});
await page.getByRole('button',{name:'Review sheet & export',exact:true}).click();
await expect(page.locator('.review-paper')).toContainText('Kept decision:');
const downloadEvent=page.waitForEvent('download');
await page.getByRole('button',{name:/Download review summary/}).click();
const download=await downloadEvent;await download.saveAs(fileURLToPath(new URL('live-review.txt',output)));
await page.screenshot({path:fileURLToPath(new URL('live-comparison-report.png',output)),fullPage:true});
await page.getByRole('navigation',{name:'Workspace',exact:true}).getByRole('button',{name:/Maps & replay/}).click();
await expect(page.locator('.maps-evidence-strip')).toContainText('Recorded simulation');
await page.screenshot({path:fileURLToPath(new URL('live-map.png',output)),fullPage:true});
expect(errors).toEqual([]);
console.log('PASS real suggestion → matched comparison → keep → report/download + recorded map');
}catch(e){console.log('FAIL '+e.message);await page.screenshot({path:fileURLToPath(new URL('live-failure.png',output)),fullPage:true});process.exitCode=1;}
await browser.close();
