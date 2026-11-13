import { chromium } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir=path.dirname(fileURLToPath(import.meta.url));
const browser=await chromium.launch({channel:'chrome',headless:true});
try{const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.goto('http://127.0.0.1:8772/docs/design/mockups/navigation-walkthrough/index.html?study=recorded#results');await page.getByRole('heading',{name:'Start with the north work area.'}).waitFor();for(const route of ['setup-source','setup-people','setup-run','maps','report']){await page.evaluate(r=>location.hash=r,route);await page.waitForTimeout(100);await page.screenshot({path:path.join(dir,`review-${route}.png`),fullPage:true})}console.log('Captured source, people, run, maps and report for full journey review.')}finally{await browser.close()}
