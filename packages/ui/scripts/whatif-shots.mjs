// What-if UI screenshots (coding agent; not a gate): drives the app in the installed Chrome (Playwright `channel:
// 'chrome'`, no browser download) against a running dev server. Opens the What-if tab of a scene, waits for the base gaze
// (A, quick-look seed), then applies variants through the page's controller (`window.__whatIf`, the same edits the
// palette and property panel make) and saves A | B for G, E and (tier 1) the Δ map.
//   npx vite --port 5233 --strictPort   (in packages/ui, another shell)
//   node scripts/whatif-shots.mjs <outDir> <variants.json> [scene]
// variants.json: [{ "name": "...", "edits": [Edit, …], "select"?: id, "rerun"?: true }] — edits per spec §11.2. The file
// may be written after the base gaze is shown: the script writes <outDir>/base-info.json (most exposed desks and rooms
// with their points) and waits for the variants file.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [outDir = 'whatif-shots', variantsFile, scene = 'arch540-b'] = process.argv.slice(2);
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
const info = await page.evaluate(() => {
  const c = window.__whatIf, out = c.baseOut(), p = c.base;
  return out.levels.map((l) => ({
    level: l.id,
    desks: Object.entries(l.E.desks).map(([id, e]) => ({ id, in_view_min_per_100ph: (e.passers.in_view * l.per_100_person_h) / 60, point: p.targets.find((t) => t.id === id)?.point, room: p.targets.find((t) => t.id === id)?.room }))
      .sort((a, b) => b.in_view_min_per_100ph - a.in_view_min_per_100ph).slice(0, 25),
    rooms: Object.entries(l.E.rooms).map(([id, e]) => ({ id, tag: e.tag, in_view_min_per_100ph: (e.passers.in_view * l.per_100_person_h) / 60 })),
  }));
});
writeFileSync(`${outDir}/base-info.json`, JSON.stringify(info, null, 1));
console.log('wrote base-info.json; waiting for', variantsFile);
while (!existsSync(variantsFile)) await page.waitForTimeout(5000);
await page.waitForTimeout(1000);
const variants = JSON.parse(readFileSync(variantsFile, 'utf8'));

for (const v of variants) {
  const t1 = Date.now();
  await page.evaluate((v) => {
    const c = window.__whatIf;
    c.setVariant({ ...c.variant, id: v.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: v.name, edits: v.edits });
    if (v.select) c.select(v.select);
  }, v);
  const tier = await page.evaluate(() => window.__whatIf.ev.cls && window.__whatIf.ev.cls.sim_tier);
  if (tier === 2 && v.rerun) await page.evaluate(() => window.__whatIf.rerun());
  console.log(v.name, 'applied, tier', tier);
  await page.waitForFunction(() => { const r = window.__whatIf.result(); return r && ((r.phase === 'done' && r.seeds.size > 0) || r.phase === 'error'); }, null, { timeout: WAIT_MS, polling: 1000 });
  const err = await page.evaluate(() => { const r = window.__whatIf.result(); return r.phase === 'error' ? r.message : null; });
  if (err) { console.error('variant gaze error:', err); continue; }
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
