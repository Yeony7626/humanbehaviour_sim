import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
const level3 = JSON.parse(readFileSync(new URL('./native-level3-fixture.json', import.meta.url), 'utf8')) as typeof import('./native-level3-fixture.json');

// These are actual converter outputs from the Python bridge's synthetic native fixture,
// not a claim that this browser test communicates with a live Rhino application.
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../../tools/rhino/bridge/fixtures/${name}.json`, import.meta.url), 'utf8'));
const connection = { endpoint: 'http://127.0.0.1:18799', token: 'test-only-local-token-12345678901234567890' };
test('native floor is reviewed before Run; failed resync preserves its saved revision', async ({ page }, testInfo) => {
  const errors: string[] = [], workers: string[] = [];
  page.on('pageerror', error => errors.push(error.message)); page.on('worker', worker => workers.push(worker.url()));
  let snapshots = 0, invalid = false;
  await page.route('http://127.0.0.1:18799/**', route => {
    const request = route.request(), headers = { 'Access-Control-Allow-Origin': 'http://127.0.0.1:5201', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Content-Type': 'application/json' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    expect(request.headers().authorization).toBe(`Bearer ${connection.token}`);
    if (request.url().endsWith('/v1/status')) return route.fulfill({ headers, body: JSON.stringify(fixture('status')) });
    snapshots++;
    const snapshot = fixture('snapshot'); if (invalid) snapshot.document.id = 'different-document';
    return route.fulfill({ headers, body: JSON.stringify(snapshot) });
  });
  await page.goto(`/?panel=connect&fidelity=draft&seeds=1#rhino=${encodeURIComponent(JSON.stringify(connection))}`);
  await expect(page.getByText('Bridge test.3dm', { exact: true })).toBeVisible();
  expect(new URL(page.url()).hash).toBe(''); expect(snapshots).toBe(0); expect(workers).toHaveLength(0);
  await page.getByRole('button', { name: 'Sync floor', exact: true }).click();
  await expect(page.getByRole('img', { name: /Synced floor preview/ })).toBeVisible();
  await expect(page.getByText('2 rooms · 2 openings · 2 objects', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open and run', exact: true })).toBeDisabled();
  expect(workers).toHaveLength(0);
  await page.getByLabel('Selected room', { exact: true }).selectOption(fixture('snapshot').plan.rooms.find((room: { label: string }) => room.label === 'Office').id);
  await page.getByLabel('Area per person for Office', { exact: true }).fill('10');
  await page.getByRole('button', { name: 'Apply room', exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('native-review-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.screenshot({ path: testInfo.outputPath('native-review-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('checkbox', { name: 'I checked room uses, capacity, furniture and access.' }).check();
  await page.getByRole('button', { name: 'Open and run', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'What the plan does', exact: true })).toBeVisible();
  const scene = new URL(page.url()).searchParams.get('scene'); expect(scene).toMatch(/^import-/);
  await expect.poll(() => workers.length).toBeGreaterThan(0);
  const rows = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('behavior-sim-imports'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    try { return await new Promise<unknown[]>((resolve, reject) => { const request = db.transaction('plans').objectStore('plans').getAll(); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); } finally { db.close(); }
  });
  expect(rows).toHaveLength(1); expect(JSON.stringify(rows)).not.toContain(connection.token);
  expect(JSON.stringify(rows)).toContain('00000000-0000-0000-0000-000000000031');
  await page.getByRole('button', { name: 'Sync Rhino floor', exact: true }).click();
  await page.getByRole('button', { name: 'Sync floor', exact: true }).click();
  await expect(page.getByText('The model is unchanged since the last opened snapshot.')).toBeVisible();
  invalid = true;
  await page.getByRole('button', { name: 'Sync floor', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('document or floor changed');
  expect(new URL(page.url()).searchParams.get('scene')).toBe(scene);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'What the plan does', exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('scene')).toBe(scene);
  await page.unroute('http://127.0.0.1:18799/**'); await page.reload();
  await expect(page.getByRole('tab', { name: 'What the plan does', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect Rhino', exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('scene')).toBe(scene);
  expect(errors).toEqual([]);
});

test('actual Level 3 geometry can be corrected and explicitly prepared for an upper-floor run', async ({ page }, testInfo) => {
  const workers: string[] = [], errors: string[] = [];
  page.on('worker', worker => workers.push(worker.url())); page.on('pageerror', error => errors.push(error.message));
  const status = { protocol: level3.protocol, application: 'Rhino', applicationVersion: 'saved-file fixture', document: level3.document,
    floors: [{ id: level3.levelId, name: 'Level 3 · Offices', elevationM: 7, roomCount: 5, furnitureCount: 0 }], ready: true, diagnostics: [] };
  await page.route('http://127.0.0.1:18799/**', route => route.fulfill({ headers: { 'Access-Control-Allow-Origin': 'http://127.0.0.1:5201', 'Content-Type': 'application/json' }, body: JSON.stringify(route.request().url().endsWith('/v1/status') ? status : level3) }));
  await page.goto(`/?panel=connect&fidelity=draft&seeds=1#rhino=${encodeURIComponent(JSON.stringify(connection))}`);
  await page.getByRole('button', { name: 'Sync floor', exact: true }).click();
  await expect(page.getByText('5 rooms · 4 openings · 0 objects', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open and run', exact: true })).toBeDisabled();
  expect(workers).toHaveLength(0);
  for (const [label, name, use, capacity] of [['Space 3', 'Circulation (test)', 'corridor', '0'], ['Space 1', 'North office (test)', 'open-plan', '2'], ['Space 5', 'South office (test)', 'open-plan', '2']]) {
    await page.getByLabel('Selected room', { exact: true }).selectOption(level3.plan.rooms.find(room => room.label === label)!.id);
    await page.getByLabel(`Name for ${label}`, { exact: true }).fill(name);
    await page.getByLabel(`Use for ${label}`, { exact: true }).selectOption(use);
    await page.getByLabel(`Capacity for ${label}`, { exact: true }).fill(capacity);
    if (use === 'open-plan') await page.getByLabel(`Area per person for ${label}`, { exact: true }).fill('50');
    await page.getByRole('button', { name: 'Apply room', exact: true }).click();
  }
  await page.getByRole('tab', { name: 'Arrival', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm arrival', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Place arrival on plan', exact: true }).click();
  const position = await page.locator('svg.native-plan').evaluate(element => {
    const point = new DOMPoint(701, 32).matrixTransform((element as SVGSVGElement).getScreenCTM()!); return { x: point.x, y: point.y };
  });
  await page.mouse.click(position.x, position.y);
  await page.getByRole('button', { name: 'Confirm arrival', exact: true }).click();
  await expect(page.getByText(/estimated occupants/, { exact: false })).toBeVisible();
  await page.getByRole('tab', { name: 'Doors', exact: true }).click();
  const from = await page.getByLabel('From room', { exact: true }).inputValue();
  await page.getByLabel('To room', { exact: true }).selectOption(from);
  await page.getByRole('button', { name: 'Apply opening', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Correction not applied');
  await expect(page.locator('line.native-door')).toHaveCount(4);
  await page.getByRole('tab', { name: 'Rooms', exact: true }).click();
  await page.getByLabel('Selected room', { exact: true }).selectOption(level3.plan.rooms.find(room => room.label === 'Space 1')!.id);
  expect(workers).toHaveLength(0);
  await page.screenshot({ path: testInfo.outputPath('level3-review-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.screenshot({ path: testInfo.outputPath('level3-review-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('checkbox', { name: 'I checked room uses, capacity, furniture and access.' }).check();
  await page.getByRole('button', { name: 'Open and run', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'What the plan does', exact: true })).toBeVisible();
  await expect.poll(() => workers.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
