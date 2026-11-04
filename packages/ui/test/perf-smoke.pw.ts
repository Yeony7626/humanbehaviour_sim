// UX loop 1 (R1f) — perf smoke test, not a gate. Opens the A/B results (a short 1-day comparison of the office floor and
// its café-moved partner, 07:00–10:00), opens every fold so the page holds its heaviest state, then switches to Design
// review and checks that the switch paints within 2 s and that fewer than 10 canvases are alive (one tab's canvases only).
import { expect, test } from '@playwright/test';

test('perf.ab_to_review_switch_is_fast_and_light', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('behavior-sim.welcome.dismissed.v1', '1'); } catch { /* none */ } });
  await page.goto('/?scene=office-morning&seeds=1');
  await page.getByRole('tab', { name: /^Try a change/ }).click(); await page.getByRole('button', { name: /Compare with option B/ }).click();
  await expect(page.getByTestId('ab-empty')).toBeVisible();
  await page.getByRole('button', { name: /^Run A\/B/ }).click();
  await expect(page.getByTestId('ab-summary')).toBeVisible({ timeout: 480_000 });
  // The heaviest A/B state: every fold open (question tables, flow panes, difference maps).
  for (const id of ['fold-q1', 'fold-q2', 'fold-q3', 'fold-q4', 'fold-flow', 'fold-delta']) {
    const f = page.getByTestId(id);
    if (await f.count()) await f.locator('summary').first().click();
  }
  await page.waitForTimeout(500);
  const abCanvases = await page.evaluate(() => document.querySelectorAll('canvas').length);

  const ms = await page.evaluate(async () => {
    const t0 = performance.now();
    const btn = [...document.querySelectorAll('button[role="tab"]')].find((b) => /What the plan does/.test(b.textContent ?? '')) as HTMLButtonElement;
    btn.click();
    // Wait until the review's main column is in the DOM and a frame has painted.
    await new Promise<void>((resolve) => { const tick = () => (document.querySelector('main.run.read') ? requestAnimationFrame(() => resolve()) : requestAnimationFrame(tick)); tick(); });
    return performance.now() - t0;
  });
  const alive = await page.evaluate(() => document.querySelectorAll('canvas').length);
  console.log(`A/B canvases with every fold open: ${abCanvases}; switch to What the plan does: ${ms.toFixed(0)} ms; canvases alive after: ${alive}`);
  expect(ms).toBeLessThan(2000);
  expect(alive).toBeLessThan(10);
  // And back: the comparison survived the tab switch (it lives in the A/B store).
  await page.getByRole('tab', { name: /^Try a change/ }).click(); await page.getByRole('button', { name: /Compare with option B/ }).click();
  await expect(page.getByTestId('ab-summary')).toBeVisible();
});
