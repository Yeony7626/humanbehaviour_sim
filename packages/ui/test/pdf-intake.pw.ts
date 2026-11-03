import { expect, test, type Page, type TestInfo } from '@playwright/test';

const stream = (body: Buffer | string, extra = '') => {
  const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body, 'ascii');
  return Buffer.concat([Buffer.from(`<< /Length ${bytes.length} ${extra} >>\nstream\n`), bytes, Buffer.from('\nendstream')]);
};

function pdfDocument(objects: Buffer[]): Buffer {
  const chunks = [Buffer.from('%PDF-1.4\n')], offsets = [0];
  let length = chunks[0].length;
  objects.forEach((object, i) => {
    offsets.push(length);
    const part = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), object, Buffer.from('\nendobj\n')]);
    chunks.push(part); length += part.length;
  });
  chunks.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`));
  return Buffer.concat(chunks);
}

/** Two original test sheets: CAD paths/text, then an image-only scan of the same floor. */
function planPdf(): Buffer {
  const pixels = Buffer.alloc(300 * 200, 255);
  for (let y = 0; y < 200; y++) for (let x = 0; x < 300; x++) {
    if (((x === 50 || x === 150 || x === 250) && y >= 50 && y <= 150) || ((y === 50 || y === 150) && x >= 50 && x <= 250)) pixels[y * 300 + x] = 0;
  }
  const objects = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Resources << /Font << /F1 8 0 R >> >> /Contents 5 0 R >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Resources << /XObject << /Scan 7 0 R >> >> /Contents 6 0 R >>'),
    stream('0 G 1 w 100 100 400 200 re S 300 100 m 300 300 l S 100 330 m 500 330 l S BT /F1 16 Tf 115 210 Td (Lobby) Tj 210 0 Td (Office) Tj ET'),
    stream('q 600 0 0 400 0 0 cm /Scan Do Q'),
    stream(pixels, '/Type /XObject /Subtype /Image /Width 300 /Height 200 /ColorSpace /DeviceGray /BitsPerComponent 8'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
  ];
  return pdfDocument(objects);
}

/** A complete architectural sheet, with a separate schedule, notes and title block. */
function denseSheetPdf(scan?: Buffer): Buffer {
  const grid = Array.from({ length: 9 }, (_, i) => `680 ${280 + i * 25} m 850 ${280 + i * 25} l S`).join(' ');
  const content = [
    '0 G 2 w 90 220 480 300 re S 330 220 m 330 520 l S',
    'BT /F1 22 Tf 150 380 Td (Lobby) Tj 240 0 Td (Meeting) Tj ET',
    '0.5 w 680 280 170 200 re S 735 280 m 735 480 l S 790 280 m 790 480 l S', grid,
    'BT /F1 12 Tf 680 500 Td (ROOM FINISH SCHEDULE) Tj ET',
    'BT /F1 10 Tf 686 460 Td (Lobby) Tj 0 -25 Td (Office) Tj 0 -25 Td (Meeting) Tj ET',
    'BT /F1 12 Tf 680 220 Td (GENERAL NOTES) Tj /F1 9 Tf 0 -20 Td (Verify all dimensions on site.) Tj 0 -16 Td (Refer to wall finish schedule.) Tj 0 -16 Td (Contractor to check all openings.) Tj ET',
    '0.5 w 90 30 760 80 re S 570 30 m 570 110 l S 700 30 m 700 110 l S',
    'BT /F1 18 Tf 105 77 Td (OFFICE FLOOR PLAN) Tj /F1 11 Tf 480 0 Td (PROJECT 104) Tj 130 0 Td (A101) Tj ET',
    'BT /F1 10 Tf 105 50 Td (DRAWING / REVISION 02) Tj ET',
  ].join('\n');
  return pdfDocument([
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 900 600] /Resources << ${scan ? '/XObject << /Scan 5 0 R >>' : '/Font << /F1 5 0 R >>'} >> /Contents 4 0 R >>`),
    stream(scan ? 'q 900 0 0 600 0 0 cm /Scan Do Q' : content),
    scan ? stream(scan, '/Type /XObject /Subtype /Image /Width 1800 /Height 1200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode')
      : Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
  ]);
}

/** Only image bytes enter this PDF: the room names must go through real browser OCR. */
async function scannedSheetPdf(page: Page): Promise<Buffer> {
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 1800; canvas.height = 1200;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1800, 1200);
    ctx.strokeStyle = '#000'; ctx.fillStyle = '#000'; ctx.lineWidth = 4;
    ctx.strokeRect(180, 160, 960, 600); ctx.beginPath(); ctx.moveTo(660, 160); ctx.lineTo(660, 760); ctx.stroke();
    ctx.font = '44px Arial'; ctx.fillText('LOBBY', 300, 440); ctx.fillText('MEETING ROOM', 740, 440);
    ctx.lineWidth = 1; ctx.strokeRect(1360, 240, 340, 400);
    for (let y = 290; y < 640; y += 50) { ctx.beginPath(); ctx.moveTo(1360, y); ctx.lineTo(1700, y); ctx.stroke(); }
    for (const x of [1470, 1580]) { ctx.beginPath(); ctx.moveTo(x, 240); ctx.lineTo(x, 640); ctx.stroke(); }
    ctx.font = '24px Arial'; ctx.fillText('ROOM FINISH SCHEDULE', 1360, 200);
    ctx.font = '20px Arial'; ctx.fillText('Office', 1372, 280); ctx.fillText('Lobby', 1372, 330); ctx.fillText('Meeting', 1372, 380);
    ctx.font = '24px Arial'; ctx.fillText('GENERAL NOTES', 1360, 760);
    ctx.font = '18px Arial'; ctx.fillText('Verify dimensions on site.', 1360, 800); ctx.fillText('Refer to wall finish schedule.', 1360, 832);
    ctx.strokeRect(180, 980, 1520, 160); ctx.font = '36px Arial'; ctx.fillText('OFFICE FLOOR PLAN', 210, 1046);
    ctx.font = '22px Arial'; ctx.fillText('DRAWING / REVISION 02', 210, 1100); ctx.fillText('PROJECT 104 / A101', 1180, 1046);
    return canvas.toDataURL('image/jpeg', 0.97).split(',')[1];
  });
  return denseSheetPdf(Buffer.from(jpeg, 'base64'));
}

async function uploadDense(page: Page, scan = false) {
  await page.goto('/?panel=import&seeds=1&fidelity=draft');
  await page.getByTestId('plan-intake-file').setInputFiles({ name: scan ? 'dense-scan.pdf' : 'dense-cad.pdf', mimeType: 'application/pdf', buffer: scan ? await scannedSheetPdf(page) : denseSheetPdf() });
  await expect(page.getByRole('button', { name: 'Use this page' })).toBeEnabled({ timeout: 30_000 });
}

const selectedArea = (page: Page) => page.locator('.chosen-plan-area').evaluate(node => ({
  x: Number(node.getAttribute('x')), y: Number(node.getAttribute('y')),
  width: Number(node.getAttribute('width')), height: Number(node.getAttribute('height')),
}));

async function screenshot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await info.attach(name, { path, contentType: 'image/png' });
}

const inspector = (page: Page, name: 'Rooms' | 'Access') =>
  page.getByRole('group', { name: 'Review category' }).getByRole('button', { name, exact: true });

async function chooseGroundFloor(page: Page) {
  await inspector(page, 'Access').click();
  await expect(page.getByLabel('Floor access')).toBeVisible();
  await page.getByLabel('Floor access').selectOption('ground');
  await inspector(page, 'Rooms').click();
}

async function detectDense(page: Page) {
  await page.getByRole('button', { name: 'Use this page' }).click();
  await point(page, 180, 160); await point(page, 1140, 160);
  await page.getByLabel('Actual length').fill('12');
  await page.getByRole('button', { name: 'Set scale & find rooms' }).click();
  await expect(page.getByRole('heading', { name: '2 room outlines found.' })).toBeVisible({ timeout: 75_000 });
  await page.getByRole('button', { name: 'Use these room outlines' }).click();
  await chooseGroundFloor(page);
}

async function upload(page: Page) {
  await page.goto('/?panel=import&seeds=1&fidelity=draft');
  await page.getByTestId('plan-intake-file').setInputFiles({ name: 'two-room-test.pdf', mimeType: 'application/pdf', buffer: planPdf() });
  await expect(page.getByRole('button', { name: 'Use this page' })).toBeEnabled({ timeout: 30_000 });
}

async function point(page: Page, x: number, y: number) {
  const canvas = page.getByRole('application');
  const size = await canvas.evaluate((node: SVGSVGElement) => ({ x: node.viewBox.baseVal.x, y: node.viewBox.baseVal.y, width: node.viewBox.baseVal.width, height: node.viewBox.baseVal.height }));
  const box = await canvas.boundingBox();
  if (!box) throw new Error('The drawing canvas is not visible.');
  await canvas.click({ position: { x: (x - size.x) / size.width * box.width, y: (y - size.y) / size.height * box.height } });
}

async function calibrate(page: Page, manual = true) {
  await page.getByRole('button', { name: 'Use this page' }).click();
  await point(page, 300, 300); await point(page, 1500, 300);
  await page.getByLabel('Actual length').fill('10');
  await page.getByRole('button', { name: 'Set scale & find rooms' }).click();
  await expect(page.getByRole('button', { name: 'Draw rooms manually' })).toBeVisible({ timeout: 75_000 });
  if (manual) {
    await page.getByRole('button', { name: 'Draw rooms manually' }).click();
  }
  await chooseGroundFloor(page);
}

async function traceRooms(page: Page) {
  await page.getByRole('button', { name: 'Add rectangle', exact: true }).click();
  await page.getByLabel('Room name').fill('Lobby');
  await page.getByLabel('Programme', { exact: true }).selectOption('lobby');
  await point(page, 300, 300); await point(page, 900, 900);
  await page.getByLabel('Room name').fill('Office');
  await page.getByLabel('Programme', { exact: true }).selectOption('open-plan');
  await point(page, 900, 300); await point(page, 1500, 900);
  await expect(page.locator('.traced-room')).toHaveCount(2);
}

async function countDrawingPixels(page: Page) {
  return page.locator('.intake-sheet img').evaluate(async (node: HTMLImageElement) => {
    await node.decode();
    const canvas = document.createElement('canvas'); canvas.width = node.naturalWidth; canvas.height = node.naturalHeight;
    const ctx = canvas.getContext('2d')!; ctx.drawImage(node, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let dark = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 100 && pixels[i + 1] < 100 && pixels[i + 2] < 100) dark++;
    return dark;
  });
}

test('renders vector and image-only PDF pages locally using the real PDF worker', async ({ page }) => {
  const workers: string[] = [], errors: string[] = [];
  page.on('worker', worker => workers.push(worker.url()));
  page.on('pageerror', error => errors.push(error.message));
  await upload(page);
  expect(await countDrawingPixels(page)).toBeGreaterThan(500);
  await page.getByLabel('PDF page').selectOption('2');
  await expect(page.getByRole('img', { name: 'Page 2 of two-room-test.pdf' })).toBeVisible();
  expect(await countDrawingPixels(page)).toBeGreaterThan(500);
  expect(workers.some(url => url.includes('pdf.worker'))).toBe(true);
  expect(errors).toEqual([]);
});

test('changing sheets clears the previous trace and calibration', async ({ page }) => {
  await upload(page); await calibrate(page); await traceRooms(page);
  await page.getByText('Scale & plan area', { exact: true }).click();
  await page.getByRole('button', { name: 'Adjust scale' }).click();
  await page.getByRole('button', { name: 'Back to pages' }).click();
  await page.getByLabel('PDF page').selectOption('2');
  await expect(page.getByRole('button', { name: 'Use this page' })).toBeEnabled();
  await expect(page.locator('.traced-room')).toHaveCount(0);
  await expect(page.getByText('Scale not set', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Use this page' }).click();
  await expect(page.getByText('0 of 2 points marked')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Set scale & find rooms' })).toBeDisabled();
});

test('rejects a disguised PDF and malformed JSON without entering the studio', async ({ page }) => {
  await page.goto('/?panel=import');
  await page.getByTestId('plan-intake-file').setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('This is not a PDF') });
  await expect(page.getByRole('alert')).toContainText('not a PDF');
  await page.getByTestId('plan-intake-file').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{') });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Start with your plan.' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('panel')).toBe('import');
});

test('a reviewed PDF becomes a saved, runnable single-plan review and reloads as itself', async ({ page }) => {
  await upload(page); await calibrate(page); await traceRooms(page);
  await inspector(page, 'Access').click();
  await page.getByRole('button', { name: 'Internal door', exact: true }).click();
  await point(page, 900, 500); await point(page, 900, 620);
  await page.getByRole('button', { name: 'Street entrance', exact: true }).click();
  await point(page, 300, 500); await point(page, 300, 620);
  await page.getByRole('button', { name: 'Check this plan' }).click();
  await expect(page.getByRole('heading', { name: 'Check it before you run.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open my plan in the studio' })).toBeDisabled();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download prepared plan.json' }).click();
  const download = await downloading, stream = await download.createReadStream();
  const chunks: Buffer[] = []; for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  const prepared = JSON.parse(Buffer.concat(chunks).toString());
  expect(prepared.rooms.map((r: { label: string }) => r.label)).toEqual(['Lobby', 'Office']);
  expect(prepared.doors).toHaveLength(2); expect(prepared.entrances).toHaveLength(1);
  expect(prepared.units).toBe('m');
  await page.getByRole('checkbox', { name: 'I checked the scale, rooms, access and any imported furniture footprints and heights.' }).check();
  await page.getByRole('button', { name: 'Open my plan in the studio' }).click();
  await expect(page).toHaveURL(/scene=import-/);
  expect(new URL(page.url()).searchParams.get('panel')).toBe('diagnosis');
  await expect.poll(() => page.evaluate(() => (window as any).__set?.rawPlan?.rooms?.map((r: any) => r.label)), { timeout: 30_000 }).toEqual(['Lobby', 'Office']);
  await expect.poll(() => page.evaluate(() => (window as any).__set?.state.phase), { timeout: 90_000 }).toBe('done');
  const importedScene = new URL(page.url()).searchParams.get('scene');
  await page.reload();
  await expect.poll(() => page.evaluate(() => (window as any).__set?.rawPlan?.rooms?.map((r: any) => r.label)), { timeout: 30_000 }).toEqual(['Lobby', 'Office']);
  expect(new URL(page.url()).searchParams.get('scene')).toBe(importedScene);
  expect(new URL(page.url()).searchParams.get('panel')).toBe('diagnosis');
});

const roomOutlines = (page: Page) => page.locator('.traced-room').evaluateAll(nodes => nodes.map(node =>
  (node.getAttribute('points') ?? '').split(' ').map(pair => pair.split(',').map(Number))));

for (const scan of [false, true]) {
  test(`reads room names from a dense ${scan ? 'scanned' : 'CAD'} sheet and keeps programme confirmation explicit`, async ({ page, context, baseURL }, testInfo) => {
    const errors: string[] = [], ocrRequests: string[] = [], externalRequests: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    context.on('request', request => {
      if (request.url().includes('/ocr/')) ocrRequests.push(request.url());
      if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(baseURL!).origin) externalRequests.push(request.url());
    });
    await uploadDense(page, scan);
    const area = await selectedArea(page);
    expect(area.x).toBeLessThan(180); expect(area.y).toBeLessThan(160);
    expect(area.x + area.width).toBeGreaterThan(1140); expect(area.y + area.height).toBeGreaterThan(760);
    expect(area.x + area.width).toBeLessThan(1300); expect(area.y + area.height).toBeLessThan(960);
    await screenshot(page, testInfo, `dense-${scan ? 'scan' : 'cad'}-area-desktop`);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await screenshot(page, testInfo, `dense-${scan ? 'scan' : 'cad'}-area-mobile`);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await detectDense(page);
    await expect(page.locator('.traced-room')).toHaveCount(2);
    const names = await page.locator('.intake-inventory .room-list-name').allTextContents();
    expect(names.join(' ')).toMatch(/lobby/i); expect(names.join(' ')).toMatch(/meeting/i);
    expect(names.join(' ')).not.toMatch(/schedule|notes|revision|A101|Office/i);
    await page.getByRole('button', { name: 'Check this plan' }).click();
    await expect(page.getByRole('alert')).toContainText('Choose a programme for 2 detected rooms');
    await inspector(page, 'Rooms').click();
    await point(page, 420, 480);
    await expect(page.getByLabel('Selected room name')).toHaveValue(/lobby/i);
    await expect(page.getByText(scan ? 'Name read from the scanned drawing.' : 'Name read from PDF text.', { exact: false })).toBeVisible();
    await expect(page.getByLabel('Room use', { exact: true })).toHaveValue('lobby');
    await page.getByRole('button', { name: 'Confirm suggested lobby', exact: true }).click();
    await page.getByRole('button', { name: 'Check this plan' }).click();
    await expect(page.getByRole('alert')).toContainText('Choose a programme for 1 detected room');
    await inspector(page, 'Rooms').click();
    await point(page, 900, 480);
    await expect(page.getByLabel('Selected room name')).toHaveValue(/meeting/i);
    // The detected label remains editable; choosing a programme confirms this room.
    await page.getByLabel('Selected room name').fill('Meeting West');
    await page.getByLabel('Room use', { exact: true }).selectOption('meeting');
    await expect(page.getByRole('button', { name: 'Confirm suggested meeting', exact: true })).toHaveCount(0);
    await screenshot(page, testInfo, `dense-${scan ? 'scan' : 'cad'}-names-desktop`);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await screenshot(page, testInfo, `dense-${scan ? 'scan' : 'cad'}-names-mobile`);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await inspector(page, 'Access').click();
    await page.getByRole('button', { name: 'Internal door', exact: true }).click();
    await point(page, 660, 500); await point(page, 660, 580);
    await page.getByRole('button', { name: 'Street entrance', exact: true }).click();
    await point(page, 180, 500); await point(page, 180, 580);
    await page.getByRole('button', { name: 'Check this plan' }).click();
    await expect(page.getByRole('heading', { name: 'Check it before you run.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open my plan in the studio' })).toBeDisabled();
    if (scan) {
      expect(ocrRequests.some(url => url.endsWith('/eng.traineddata.gz'))).toBe(true);
      expect(ocrRequests.every(url => new URL(url).origin === new URL(page.url()).origin)).toBe(true);
    } else expect(ocrRequests).toEqual([]);
    expect(errors).toEqual([]); expect(externalRequests).toEqual([]);
  });
}

test('manual plan area uses full-sheet coordinates and changing it clears prior geometry', async ({ page }) => {
  await uploadDense(page);
  await page.getByRole('button', { name: 'Use whole sheet', exact: true }).click();
  expect(await selectedArea(page)).toEqual({ x: 0, y: 0, width: 1800, height: 1200 });
  await page.getByRole('button', { name: 'Adjust plan area', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use this page' })).toBeDisabled();
  await point(page, 140, 120); await point(page, 1180, 800);
  const area = await selectedArea(page);
  expect(area.x).toBeCloseTo(140, 0); expect(area.y).toBeCloseTo(120, 0);
  expect(area.width).toBeCloseTo(1040, 0); expect(area.height).toBeCloseTo(680, 0);
  await detectDense(page);
  const outlines = await roomOutlines(page);
  const xs = outlines.flatMap(outline => outline.map(p => p[0])), ys = outlines.flatMap(outline => outline.map(p => p[1]));
  expect(Math.abs(Math.min(...xs) - 180)).toBeLessThan(5); expect(Math.abs(Math.max(...xs) - 1140)).toBeLessThan(5);
  expect(Math.abs(Math.min(...ys) - 160)).toBeLessThan(5); expect(Math.abs(Math.max(...ys) - 760)).toBeLessThan(5);
  await point(page, 420, 480); await expect(page.getByLabel('Selected room name')).toHaveValue('Lobby');
  await page.getByText('Scale & plan area', { exact: true }).click();
  await page.getByRole('button', { name: 'Adjust scale' }).click();
  await page.getByRole('button', { name: 'Back to pages' }).click();
  await page.getByRole('button', { name: 'Use whole sheet', exact: true }).click();
  await expect(page.locator('.traced-room')).toHaveCount(0);
  await expect(page.getByText('Scale not set', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Use this page' }).click();
  await expect(page.getByRole('button', { name: 'Set scale & find rooms' })).toBeDisabled();
});

for (const sheet of [{ page: '1', name: 'vector' }, { page: '2', name: 'scan' }]) {
  test(`automatically finds ${sheet.name} rooms and supports reviewed geometry corrections`, async ({ page }, testInfo) => {
    await upload(page);
    if (sheet.page !== '1') {
      await page.getByLabel('PDF page').selectOption(sheet.page);
      await expect(page.getByRole('img', { name: `Page ${sheet.page} of two-room-test.pdf` })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Use this page' })).toBeEnabled();
    }
    await calibrate(page, false);
    await expect(page.getByRole('heading', { name: '2 room outlines found.' })).toBeVisible();
    await page.getByRole('button', { name: 'Use these room outlines' }).click();
    await expect(page.locator('.traced-room')).toHaveCount(2);
    await page.getByRole('button', { name: 'Check this plan' }).click();
    await expect(page.getByRole('alert')).toContainText('Choose a programme for 2 detected rooms');
    await inspector(page, 'Rooms').click();

    await point(page, 600, 600);
    await page.getByLabel('Selected room name').fill('Lobby');
    await page.getByLabel('Room use', { exact: true }).selectOption('lobby');
    await point(page, 1200, 600);
    await page.getByLabel('Selected room name').fill('Office');
    await page.getByLabel('Room use', { exact: true }).selectOption('open-plan');
    await expect(page.getByText(/rooms? need a programme\./)).toHaveCount(0);
    const desktopScreenshot = testInfo.outputPath(`detected-${sheet.name}-desktop.png`);
    await page.screenshot({ path: desktopScreenshot, fullPage: true });
    await testInfo.attach(`detected-${sheet.name}-desktop`, { path: desktopScreenshot, contentType: 'image/png' });

    const original = await roomOutlines(page);
    await point(page, 600, 600);
    await page.getByRole('button', { name: 'Merge with neighbour' }).click();
    await point(page, 1200, 600);
    await expect(page.locator('.traced-room')).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo room edit' }).click();
    expect(await roomOutlines(page)).toEqual(original);

    await point(page, 600, 600);
    const selected = await page.locator('.selected-room').getAttribute('points');
    const corners = selected!.split(' ').map(pair => pair.split(',').map(Number));
    const minX = Math.min(...corners.map(p => p[0])), maxX = Math.max(...corners.map(p => p[0]));
    const minY = Math.min(...corners.map(p => p[1])), maxY = Math.max(...corners.map(p => p[1]));
    await page.getByRole('button', { name: 'Split room', exact: true }).click();
    await point(page, (minX + maxX) / 2, minY); await point(page, (minX + maxX) / 2, maxY);
    await expect(page.locator('.traced-room')).toHaveCount(3);
    await page.getByRole('button', { name: 'Undo room edit' }).click();
    expect(await roomOutlines(page)).toEqual(original);

    await point(page, 600, 600);
    const handles = page.locator('.room-corner');
    const handleIndex = await handles.evaluateAll((nodes, desired) => nodes.findIndex(node =>
      Number(node.getAttribute('cx')) === desired[0] && Number(node.getAttribute('cy')) === desired[1]), [maxX, minY]);
    expect(handleIndex).toBeGreaterThanOrEqual(0);
    await handles.nth(handleIndex).press('ArrowRight');
    const moved = await roomOutlines(page);
    expect(moved.filter(outline => outline.some(p => p[0] === maxX + 1 && p[1] === minY))).toHaveLength(2);
    await page.getByRole('button', { name: 'Undo room edit' }).click();
    expect(await roomOutlines(page)).toEqual(original);

    if (sheet.page === '2') {
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const mobileScreenshot = testInfo.outputPath('detected-scan-mobile.png');
      await page.screenshot({ path: mobileScreenshot, fullPage: true });
      await testInfo.attach('detected-scan-mobile', { path: mobileScreenshot, contentType: 'image/png' });
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    await inspector(page, 'Access').click();
    await page.getByRole('button', { name: 'Internal door', exact: true }).click();
    await point(page, 900, 500); await point(page, 900, 620);
    await page.getByRole('button', { name: 'Street entrance', exact: true }).click();
    await point(page, 300, 500); await point(page, 300, 620);
    await page.getByRole('button', { name: 'Check this plan' }).click();
    await expect(page.getByRole('heading', { name: 'Check it before you run.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open my plan in the studio' })).toBeDisabled();
  });
}
