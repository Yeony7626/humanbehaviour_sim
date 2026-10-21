// Gaze UI screenshots (coding agent; not a gate): drives the app in the installed Chrome (Playwright `channel: 'chrome'`,
// no browser download) against a running dev server, opens the Gaze tab, waits for the quick-look seed's gaze pass and
// saves the G map, E map, wall elevations, first-person view and the A/B gaze pair as PNGs.
//   npx vite --port 5233 --strictPort   (in packages/ui, another shell)
//   node scripts/gaze-shots.mjs <outDir> [scene ...]       scenes: arch540-a arch540-b office-day; "ab" = A/B gaze
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [outDir = 'gaze-shots', ...scenes] = process.argv.slice(2);
const BASE = process.env.GAZE_BASE ?? 'http://localhost:5233';
const GAZE_WAIT_MS = Number(process.env.GAZE_WAIT_MS ?? 30 * 60_000);
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1100 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.error('pageerror', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('console', m.text()); });
const shot = async (name, locator) => { const p = `${outDir}/${name}.png`; await (locator ?? page).screenshot({ path: p, ...(locator ? {} : { fullPage: false }) }); console.log('saved', p); };

for (const scene of scenes.length ? scenes : ['arch540-a', 'arch540-b']) {
  if (scene === 'ab') {
    // The review tab loads the tiny "three" scene so it does not simulate ARCH540 alongside; A and B are picked in the form.
    await page.goto(`${BASE}/?scene=three&seeds=1`);
    await page.getByRole('button', { name: 'A/B compare' }).click();
    await page.locator('.ab-form label').nth(0).locator('select').selectOption('arch540-a-private-offices');
    await page.locator('.ab-form label').nth(1).locator('select').selectOption('arch540-b-open-benching');
    await page.locator('.ab-form input[type=number]').fill('1');
    await page.getByRole('button', { name: 'Run A/B' }).click();
    const btn = page.getByRole('button', { name: /Compute gaze for A and B/ });
    await btn.waitFor({ timeout: 60 * 60_000 });
    await btn.evaluate((b) => b.click()); // the page reflows while the A/B progress updates
    await page.locator('canvas[data-testid^="gaze-ab-G-"]').first().waitFor({ timeout: GAZE_WAIT_MS });
    await page.waitForTimeout(800);
    const sec = page.locator('section.gazeab');
    await sec.scrollIntoViewIfNeeded();
    await shot('ab-gaze-G', sec);
    await sec.getByRole('button', { name: 'E · exposure' }).click();
    await page.waitForTimeout(500);
    await shot('ab-gaze-E', sec);
    continue;
  }
  const t0 = Date.now();
  await page.goto(`${BASE}/?scene=${scene}&seeds=1`);
  await page.getByRole('button', { name: /^Gaze/ }).click();
  await page.locator('canvas[data-testid^="gaze-G-"]').first().waitFor({ timeout: GAZE_WAIT_MS });
  console.log(scene, 'gaze shown after', Math.round((Date.now() - t0) / 1000), 's');
  await page.waitForTimeout(800);
  await shot(`${scene}-G-map`, page.locator('main.run'));
  const elev = page.locator('section.elevations');
  if (await elev.count()) { await elev.scrollIntoViewIfNeeded(); await shot(`${scene}-wall-elevations`, elev); }
  await page.getByRole('button', { name: 'E · exposure' }).click();
  await page.waitForTimeout(600);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(`${scene}-E-map`, page.locator('main.run'));
  // First person: 3D, the Replay clock at 10:30 (people at their desks and walking).
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await page.locator('canvas[data-testid="gaze-first-person"]').waitFor({ timeout: 10 * 60_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await shot(`${scene}-first-person`, page.locator('main.run .left'));
  await page.getByRole('button', { name: '2D plan' }).click();
}
await browser.close();
