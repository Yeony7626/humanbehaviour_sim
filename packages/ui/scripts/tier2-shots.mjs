// Tier-2 what-if screenshots (coding agent; not a gate): drives the app in the installed Chrome (Playwright
// `channel: 'chrome'`, no browser download) against a running dev server:
//   node ../../node_modules/vite/bin/vite.js --port 5241 --strictPort   (in packages/ui, another shell)
//   node scripts/tier2-shots.mjs <outDir> [N]
// ARCH540 B over 5 days → Plan diagnosis → "Test this →" on "Grow the Coffee Bar to about … seats" (N set to the given
// seats, default 29) → Plan tools: Add room (6-seat meeting room) in the east wing → Run variant (quick look, then the
// base's 5 days) → the What-if, the Jobs panel, and the Plan diagnosis with base → variant statuses on the cards.
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [outDir = 'tier2-shots', seatsArg = '29'] = process.argv.slice(2);
const N = Number(seatsArg);
const BASE = process.env.DIAG_BASE ?? 'http://localhost:5241';
const WAIT = 90 * 60_000;
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1100 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.error('pageerror', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('console', m.text()); });
await page.addInitScript(() => { try { localStorage.setItem('behavior-sim.welcome.dismissed.v1', '1'); } catch { /* none */ } });
const shot = async (name, full = true) => { const p = `${outDir}/${name}.png`; await page.screenshot({ path: p, fullPage: full }); console.log('saved', p); };
const t0 = Date.now(), log = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s · ${m}`);

await page.goto(`${BASE}/?scene=arch540-b&seeds=5`);
await page.locator('[data-tier="full"]').waitFor({ timeout: WAIT });
log('B 5-day set done');
await page.getByTestId('diagnosis').waitFor({ timeout: WAIT });
await page.waitForTimeout(2000);
await shot('1-base-diagnosis');

// "Test this →" on the café grow move.
const grow = page.locator('.dcard li', { hasText: /^Grow the / }).first();
if (await grow.count()) {
  log(`move: ${(await grow.locator('b').first().textContent())}`);
  await grow.getByRole('button', { name: /Test this/ }).click();
} else {
  // The café card did not fire on this run: preload the same template through the controller (reported as such).
  log('no "Grow the …" move on the diagnosis: preloading grow-room through the What-if controller');
  await page.getByRole('tab', { name: /What-if/ }).click();
  await page.evaluate((n) => window.__whatIf.preload({ problem_id: 'cafe-L02-cafe', title: `Grow the Coffee Bar to about ${n} seats`, template: 'grow-room', params: { room: 'L02-cafe', N: n } }), N);
}
await page.getByTestId('whatif-template').waitFor({ timeout: 60_000 });
// Adjust N to the asked seats (the template's parameter; re-expanded on the stated file).
const nInput = page.getByTestId('whatif-template').locator('label', { hasText: /^N/ }).locator('input');
if ((await nInput.inputValue()) !== String(N)) { await nInput.fill(String(N)); await nInput.blur(); }
await page.waitForTimeout(800);
log('café grow preloaded');

// Plan tools → Add room (meeting, 6 places) → click in the east wing (north open plan).
await page.getByTestId('plantool-add-room').click();
const cv = page.getByTestId('whatif-b');
const at = await page.evaluate(([wx, wy]) => {
  const ctl = window.__whatIf, plan = ctl.shown, lv = plan.levels[0].id;
  const pts = plan.rooms.filter((r) => r.level === lv).flatMap((r) => r.polygon);
  const b = { x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) };
  const c = document.querySelector('[data-testid="whatif-b"]'), r = c.getBoundingClientRect(), w = r.width, h = r.height - 24, m = 1.5;
  const bw = b.x1 - b.x0 + 2 * m, bh = b.y1 - b.y0 + 2 * m, scale = Math.max(1, Math.min(w / bw, h / bh));
  const ox = b.x0 - m - (w / scale - bw) / 2, oy = b.y1 + m + (h / scale - bh) / 2;
  return [(wx - ox) * scale, (oy - wy) * scale];
}, [46, 58]);
await cv.click({ position: { x: at[0], y: at[1] } });
await page.waitForTimeout(1000);
await shot('2-whatif-edits');
log(`edits: ${await page.evaluate(() => window.__whatIf.variant.edits.length)}; errors: ${await page.evaluate(() => JSON.stringify(window.__whatIf.ev.errors))}`);

// Run: quick look on the base's quick-look seed, then the base's 5 seeds.
await page.getByTestId('whatif-run-tier2').click();
log('tier-2 run started');
await page.waitForTimeout(20_000);
await page.locator('.jobsbtn').click().catch(() => {});
await page.waitForTimeout(800);
await shot('3-whatif-running-jobs', false);
await page.locator('.jobsbtn').click().catch(() => {});
await page.waitForFunction(() => { const r = window.__whatIf?.tier2Run?.(); return !!r && (r.set.quick || r.set.state.phase === 'done' || r.set.state.phase === 'error'); }, null, { timeout: WAIT, polling: 2000 });
log('quick look ready');
await page.getByRole('button', { name: /See base → variant/ }).click();
await page.getByTestId('diag-variant-head').waitFor({ timeout: 60_000 });
await page.waitForTimeout(1500);
await shot('4-diagnosis-quick-look');
await page.waitForFunction(() => { const r = window.__whatIf?.lastTier2?.(); return !!r && (r.set.state.phase === 'done' || r.set.state.phase === 'error'); }, null, { timeout: WAIT, polling: 5000 });
log(`run set: ${await page.evaluate(() => window.__whatIf.lastTier2().set.state.phase + ' ' + window.__whatIf.lastTier2().set.state.message)}`);
await page.waitForTimeout(2500);
await shot('5-diagnosis-variant-vs-base');
const cards = page.getByTestId('card-variant-status');
log(`statuses: ${(await cards.allTextContents()).join(' || ')}`);
const first = page.getByTestId('diag-card-1');
await first.screenshot({ path: `${outDir}/6-card-1.png` }); console.log('saved card 1');
const cafe = page.locator('.dcard', { hasText: /Coffee Bar/ }).first();
if (await cafe.count()) { await cafe.screenshot({ path: `${outDir}/7-card-coffee-bar.png` }); console.log('saved café card'); }
const vnew = page.getByTestId('diag-variant-new');
if (await vnew.count()) { await vnew.screenshot({ path: `${outDir}/8-new-cards.png` }); console.log('saved new cards'); }
// 3D of the applied plan.
await page.getByRole('tab', { name: /What-if/ }).click();
await page.getByRole('tab', { name: /^3D$/ }).click().catch(() => {});
await page.waitForTimeout(6000);
await shot('9-whatif-3d', false);
log(`tier-2 timings: ${await page.evaluate(() => JSON.stringify(window.__whatIf.lastTier2().set.timings))}`);
await browser.close();
