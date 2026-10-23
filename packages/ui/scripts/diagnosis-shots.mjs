// Plan diagnosis screenshots (coding agent; not a gate): drives the app in the installed Chrome (Playwright
// `channel: 'chrome'`, no browser download) against a running dev server.
//   npx vite --port 5241 --strictPort   (in packages/ui, another shell)
//   node scripts/diagnosis-shots.mjs <outDir> [quick|full]
// quick: the geometry / quick-look page of ARCH540 B (1 simulated day). full: ARCH540 B over 5 days, then A/B compare
// (reuses B, simulates A), back to the Plan diagnosis: B, B with problem 2 selected, A, and one card.
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [outDir = 'diagnosis-shots', mode = 'quick'] = process.argv.slice(2);
const BASE = process.env.DIAG_BASE ?? 'http://localhost:5241';
const WAIT = 60 * 60_000;
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1100 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.error('pageerror', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('console', m.text()); });
await page.addInitScript(() => { try { localStorage.setItem('behavior-sim.welcome.dismissed.v1', '1'); } catch { /* none */ } });
const shot = async (name, full = true) => { const p = `${outDir}/${name}.png`; await page.screenshot({ path: p, fullPage: full }); console.log('saved', p); };
const t0 = Date.now(), log = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s · ${m}`);

if (mode === 'quick') {
  await page.goto(`${BASE}/?scene=arch540-b&seeds=1`);
  await page.getByTestId('diagnosis').waitFor({ timeout: WAIT });
  await page.waitForTimeout(1500);
  await shot('diagnosis-B-geometry');
  await page.locator('[data-tier="full"]').waitFor({ timeout: WAIT });
  log('1-day set done');
  await page.waitForTimeout(1500);
  await shot('diagnosis-B-1day');
} else {
  await page.goto(`${BASE}/?scene=arch540-b&seeds=5`);
  await page.locator('[data-tier="full"]').waitFor({ timeout: WAIT });
  log('B 5-day set done');
  await page.getByRole('tab', { name: /A\/B compare/ }).click();
  const run = page.getByRole('button', { name: /^Run A\/B/ });
  if (await run.count()) { await run.first().click(); log('A/B started'); }
  await page.getByTestId('ab-summary').waitFor({ timeout: WAIT });
  log('A/B done');
  await page.getByRole('tab', { name: /Design review/ }).click();
  await page.getByTestId('diagnosis').waitFor({ timeout: WAIT });
  await page.locator('.dseg').waitFor({ timeout: 120_000 });
  await page.waitForTimeout(2000);
  await shot('diagnosis-B');
  await page.getByTestId('diag-card-2').click();
  await page.waitForTimeout(1200);
  await shot('diagnosis-B-sel2');
  await page.locator('.dseg button').nth(1).click();
  await page.waitForTimeout(2000);
  await shot('diagnosis-A');
  await page.locator('.dseg button').nth(0).click();
  await page.waitForTimeout(1500);
  const card = page.getByTestId('diag-card-1');
  await card.screenshot({ path: `${outDir}/diagnosis-card.png` }); console.log('saved card');
}
await browser.close();
