// Seated first-person screenshot (coding agent; not a gate): Gaze tab → 3D → a seated person (the owner's check of the
// seated look-up), installed Chrome, against a running dev server.
//   node scripts/seated-shot.mjs <out.png> [scene]      (dev server: npx vite --port 5233 --strictPort)
import { chromium } from '@playwright/test';

const [out = 'seated-first-person.png', scene = 'arch540-a'] = process.argv.slice(2);
const BASE = process.env.GAZE_BASE ?? 'http://localhost:5233';
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1100 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.error('pageerror', e.message));
const t0 = Date.now();
await page.goto(`${BASE}/?scene=${scene}&seeds=1`);
await page.getByRole('button', { name: /^Gaze/ }).click();
await page.locator('canvas[data-testid^="gaze-G-"]').first().waitFor({ timeout: 40 * 60_000 });
console.log('gaze after', Math.round((Date.now() - t0) / 1000), 's');
await page.getByRole('button', { name: '3D', exact: true }).click();
const fp = page.locator('canvas[data-testid="gaze-first-person"]');
await fp.waitFor({ timeout: 20 * 60_000 });
await page.waitForTimeout(1500);
const sel = page.locator('.firstperson select').first();
const seated = await sel.locator('option', { hasText: 'sitting' }).first().getAttribute('value');
if (!seated) throw new Error('no seated person at this moment');
await sel.selectOption(seated);
await page.waitForTimeout(1500);
await page.locator('main.run .left').screenshot({ path: out });
console.log('saved', out, 'person', seated);
await browser.close();
