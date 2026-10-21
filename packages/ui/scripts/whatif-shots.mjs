// What-if UI screenshots (coding agent; not a gate): drives the app in the installed Chrome (Playwright `channel:
// 'chrome'`, no browser download) against a running dev server. Opens the What-if tab of a scene, waits for the base gaze
// (A, quick-look seed), then applies variants through the page's controller (`window.__whatIf`, the same edits the
// palette and property panel make) and saves A | B for G, E and (tier 1) the Δ map.
//   npx vite --port 5233 --strictPort   (in packages/ui, another shell)
//   node scripts/whatif-shots.mjs <outDir> <variants.json> [scene]
// variants.json: [{ "name": "...", "edits": [Edit, …], "select"?: id, "rerun"?: true }] — edits per spec §11.2.
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [outDir = 'whatif-shots', variantsFile, scene = 'arch540-b'] = process.argv.slice(2);
const variants = JSON.parse(readFileSync(variantsFile, 'utf8'));
const BASE = process.env.GAZE_BASE ?? 'http://localhost:5233';
const WAIT_MS = Number(process.env.GAZE_WAIT_MS ?? 40 * 60_000);
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1800, height: 1250 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.error('pageerror', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('console', m.text()); });
const shot = async (name, locator) => { const p = `${outDir}/${name}.png`; await locator.screenshot({ path: p }); console.log('saved', p); };

const t0 = Date.now();
await page.goto(`${BASE}/?scene=${scene}&seeds=1`);
await page.getByRole('button', { name: 'What-if', exact: true }).waitFor({ timeout: 120_000 });
await page.waitForFunction(() => !!window.__whatIf, null, { timeout: 120_000 });
await page.getByRole('button', { name: 'What-if', exact: true }).click();
await page.waitForFunction(() => window.__whatIf && window.__whatIf.baseSeeds().length > 0, null, { timeout: WAIT_MS, polling: 2000 });
console.log(scene, 'base gaze after', Math.round((Date.now() - t0) / 1000), 's');
const main = page.locator('main.run');
await page.waitForTimeout(800);
await shot(`${scene}-base-G`, main);

for (const v of variants) {
  const t1 = Date.now();
  await page.evaluate((v) => {
    const c = window.__whatIf;
    c.setVariant({ ...c.variant, id: v.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: v.name, edits: v.edits });
    if (v.select) c.select(v.select);
  }, v);
  const tier = await page.evaluate(() => window.__whatIf.ev.cls && window.__whatIf.ev.cls.sim_tier);
  if (tier === 2 && v.rerun) await page.evaluate(() => window.__whatIf.rerun());
  await page.waitForFunction(() => { const r = window.__whatIf.result(); return r && r.phase === 'done' && r.seeds.size > 0; }, null, { timeout: WAIT_MS, polling: 1000 });
  const info = await page.evaluate(() => { const c = window.__whatIf, r = c.result(); return { cls: c.ev.cls, seeds: [...r.seeds.values()].map((s) => ({ seed: s.seed, method: s.method, wall_s: s.wall_ms / 1000 })) }; });
  console.log(v.name, JSON.stringify(info), 'after', Math.round((Date.now() - t1) / 1000), 's');
  const slug = v.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /^G · where eyes land/ }).click();
  await page.waitForTimeout(600);
  await shot(`${slug}-G`, main);
  await page.getByRole('button', { name: /^E · who is seen/ }).click();
  await page.waitForTimeout(600);
  await shot(`${slug}-E`, main);
  const delta = page.getByRole('button', { name: /^Δ G floor/ });
  if (await delta.isEnabled()) { await delta.click(); await page.waitForTimeout(600); await shot(`${slug}-dG`, main); }
  await page.getByRole('button', { name: /^G · where eyes land/ }).click();
}
await browser.close();
