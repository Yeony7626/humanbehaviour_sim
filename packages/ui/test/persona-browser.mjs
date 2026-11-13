// Manual browser proof against the real UI and worker: node test/persona-browser.mjs [scene]
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
const scene = process.argv[2] || 'three';
const out = new URL('../../../output/persona/', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:5179/?scene=${scene}&seeds=1&panel=maps&map=day`);
  await page.getByTestId('persona-brief').waitFor({ timeout: 300000 });
  const cards = page.locator('.persona-card');
  if (!await cards.count()) throw new Error('No recorded candidates');
  await page.screenshot({ path: `${out}/${scene}-brief.png`, fullPage: true });
  console.log('BRIEF', await page.locator('.persona-intro').innerText());
  await cards.first().click();
  await page.getByTestId('persona-replay').waitFor();
  await page.getByRole('button', { name: 'Next moment →' }).waitFor();
  // Wait on seek completion, not a fixed simulation delay.
  await page.waitForFunction(() => !document.querySelector('.persona-controls')?.textContent.includes('Loading the recorded moment'));
  const next = page.getByRole('button', { name: 'Next moment →' });
  await next.click();
  await page.waitForFunction(() => !document.querySelector('.persona-controls')?.textContent.includes('Loading the recorded moment'));
  await page.screenshot({ path: `${out}/${scene}-replay.png`, fullPage: true });
  await page.getByRole('button', { name: 'Play their day', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Choose another person', exact: false }).click();
  await page.getByTestId('persona-brief').waitFor();
  if (await cards.count() > 1) { await cards.last().click(); await page.getByTestId('persona-replay').waitFor(); }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${out}/${scene}-mobile.png`, fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2)) throw new Error('Horizontal overflow on mobile');
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('PASS: selection, moment seek, play/pause, reselect, mobile and console');
} finally { await browser.close(); }
