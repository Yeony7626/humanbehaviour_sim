// Coding-agent tests for the local PDF preview adapter, not phase-gate files.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { File } from 'node:buffer';
import type { PDFPageProxy } from 'pdfjs-dist';
import { loadPdf } from '../src/import/pdf/pdfDocument';
type RenderParameters = Parameters<PDFPageProxy['render']>[0];
type PDFOperatorList = Awaited<ReturnType<PDFPageProxy['getOperatorList']>>;
type TextContent = Awaited<ReturnType<PDFPageProxy['getTextContent']>>;

const pdfjs = vi.hoisted(() => ({
  getDocument: vi.fn(), GlobalWorkerOptions: { workerSrc: '' }, AnnotationMode: { DISABLE: 0 },
  OPS: { showText: 44, showSpacedText: 45, nextLineShowText: 46, nextLineSetSpacingShowText: 47,
    beginMarkedContent: 69, beginMarkedContentProps: 70, endMarkedContent: 71, constructPath: 91,
    stroke: 20, closeStroke: 21, fill: 22, eoFill: 23, fillStroke: 24, eoFillStroke: 25, closeFillStroke: 26, closeEOFillStroke: 27,
    endPath: 28, shadingFill: 62, endInlineImage: 65, paintXObject: 66, paintImageMaskXObject: 83,
    paintImageMaskXObjectGroup: 84, paintImageXObject: 85, paintInlineImageXObject: 86, paintInlineImageXObjectGroup: 87,
    paintImageXObjectRepeat: 88, paintImageMaskXObjectRepeat: 89, paintSolidColorImageMask: 90, rawFillPath: 94 },
  Util: { transform: (a: number[], b: number[]) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]] },
}));
vi.mock('pdfjs-dist', () => pdfjs);

const file = (content = '%PDF-1.7\nfixture') => new File([content], 'plan.pdf', { type: 'application/pdf' }) as unknown as globalThis.File;
const deferred = <T>() => {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
};

function renderer(width = 600, height = 900) {
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: width * scale, height: height * scale, scale, transform: [scale, 0, 0, -scale, 0, height * scale] }),
    getTextContent: vi.fn<() => Promise<TextContent>>(async () => ({ items: [], styles: {}, lang: null })),
    getOperatorList: vi.fn(async () => ({ fnArray: [] as number[], argsArray: [] as unknown[][] })),
    render: vi.fn((_options?: RenderParameters) => ({ promise: Promise.resolve(), cancel: vi.fn() })),
    cleanup: vi.fn(),
  };
  const document = { numPages: 2, getPage: vi.fn(async () => page), getOptionalContentConfig: vi.fn(async () => ({
    [Symbol.iterator]: () => new Map<string, { name: string; visible: boolean }>().entries(), setVisibility: vi.fn(),
  })) };
  const loading = { promise: Promise.resolve(document), destroy: vi.fn(async () => {}) };
  pdfjs.getDocument.mockReturnValue(loading);
  return { page, document, loading };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0 }) });
});
afterEach(() => vi.unstubAllGlobals());

describe('local PDF preview', () => {
  it('lists only layers referenced by the page and supports explicit analysis exclusions', async () => {
    const { page, document } = renderer(600, 400), setVisibility = vi.fn();
    document.getOptionalContentConfig.mockResolvedValue({ [Symbol.iterator]: () => new Map([
      ['object', { name: 'OBJECT', visible: true }], ['wall', { name: 'Wall', visible: true }], ['next', { name: 'Next page layer', visible: true }],
    ]).entries(), setVisibility });
    page.getOperatorList.mockResolvedValue({ fnArray: [70, 70], argsArray: [['OC', { type: 'OCG', id: 'object' }], ['OC', { type: 'OCG', id: 'wall' }]] });
    const loaded = await loadPdf(file());
    expect(await loaded.getLayers(1)).toEqual([
      { id: 'object', name: 'OBJECT', kind: 'other', visible: true }, { id: 'wall', name: 'Wall', kind: 'structure', visible: true },
    ]);
    expect(page.render).not.toHaveBeenCalled(); expect(setVisibility).not.toHaveBeenCalled();
    const result = await loaded.renderAnalysisRegion(1, { x: 30, y: 30, width: 600, height: 300 }, 1800, 1200, ['object']);
    expect(result.analysisLayers).toEqual({ used: true, kept: ['Wall'], hidden: ['OBJECT'] });
    expect(setVisibility).toHaveBeenCalledWith('object', false, false);
    await loaded.dispose(); await expect(loaded.getLayers(1)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('renders furniture paint only, omitting unlayered boxes and text while retaining transforms and clip paths', async () => {
    const { page, document } = renderer(600, 400);
    document.getOptionalContentConfig.mockResolvedValue({ [Symbol.iterator]: () => new Map([
      ['object', { name: 'OBJECT', visible: true }], ['furn', { name: 'Furniture', visible: true }],
    ]).entries(), setVisibility: vi.fn() });
    const operators = { fnArray: [12, 29, 91, 91, 70, 91, 44, 71, 70, 85, 71], argsArray: [
      [], [], [28, [], null], [20, [], null], ['OC', { type: 'OCG', id: 'furn' }], [20, [], null], [], [], ['OC', { type: 'OCG', id: 'object' }], [], [],
    ] };
    page.getOperatorList.mockResolvedValue(operators);
    const loaded = await loadPdf(file());
    const result = await loaded.renderFurnitureRegion(1, { x: 30, y: 30, width: 600, height: 300 }, 1800, 1200);
    expect(result.furnitureLayers).toEqual({ used: true, selected: ['Furniture'] });
    expect(result.analysisLayers).toBeUndefined();
    const filter = page.render.mock.calls[0][0]!.operationsFilter!;
    expect(operators.fnArray.map((_, index) => filter(index, operators))).toEqual([true, true, true, false, true, true, false, true, true, false, true]);
    const explicit = await loaded.renderFurnitureRegion(1, { x: 30, y: 30, width: 600, height: 300 }, 1800, 1200, ['object']);
    expect(explicit.furnitureLayers).toEqual({ used: true, selected: ['OBJECT'] });
    const explicitFilter = page.render.mock.calls[1][0]!.operationsFilter!;
    expect(operators.fnArray.map((_, index) => explicitFilter(index, operators))).toEqual([true, true, true, false, true, false, false, true, true, true, true]);
    const empty = await loaded.renderFurnitureRegion(1, { x: 30, y: 30, width: 600, height: 300 }, 1800, 1200, []);
    expect(empty.furnitureLayers).toEqual({ used: false, selected: [] });
    const emptyFilter = page.render.mock.calls[2][0]!.operationsFilter!;
    expect([3, 5, 6, 9].map(i => emptyFilter(i, operators))).toEqual([false, false, false, false]);
    await loaded.dispose();
  });

  it('filters explicit page layers only in analysis and obtains a fresh config for every analysis render', async () => {
    const { page, document } = renderer(600, 400);
    const configs: { setVisibility: ReturnType<typeof vi.fn> }[] = [];
    document.getOptionalContentConfig.mockImplementation(async () => {
      const config = { [Symbol.iterator]: () => new Map([
        ['wall', { name: 'Wall', visible: true }], ['furn', { name: 'Furniture', visible: true }],
        ['other-page', { name: 'DIM', visible: true }],
      ]).entries(), setVisibility: vi.fn() };
      configs.push(config); return config;
    });
    page.getOperatorList.mockResolvedValue({ fnArray: [70, 70], argsArray: [['OC', { type: 'OCG', id: 'wall' }], ['OC', { type: 'OCG', id: 'furn' }]] });
    const loaded = await loadPdf(file());
    expect((await loaded.renderPage(1)).analysisLayers).toBeUndefined();
    expect(document.getOptionalContentConfig).not.toHaveBeenCalled();
    expect((await loaded.renderPage(1, 1200, true)).analysisLayers).toEqual({ used: true, kept: ['Wall'], hidden: ['Furniture'] });
    const firstOptions = page.render.mock.calls[1][0]!;
    expect(await firstOptions.optionalContentConfigPromise).toBe(configs[0]);
    await loaded.renderRegion(1, { x: 30, y: 30, width: 600, height: 300 }, 1800, 1200, true);
    expect(configs).toHaveLength(2);
    expect(configs[0]).not.toBe(configs[1]);
    expect(configs.map(c => c.setVisibility.mock.calls)).toEqual([[['furn', false, false]], [['furn', false, false]]]);
    await loaded.renderPage(2);
    expect(page.render.mock.calls[3][0]!.optionalContentConfigPromise).toBeUndefined();
    expect(configs).toHaveLength(2);
    await loaded.dispose();
  });

  it('does not render or publish layer results if disposal occurs while layer evidence is loading', async () => {
    const { page, document } = renderer();
    const pending = deferred<Awaited<ReturnType<typeof document.getOptionalContentConfig>>>();
    document.getOptionalContentConfig.mockReturnValue(pending.promise);
    const loaded = await loadPdf(file()), rendering = loaded.renderPage(1, 1200, true);
    const rejected = expect(rendering).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(document.getOptionalContentConfig).toHaveBeenCalledOnce());
    await loaded.dispose();
    pending.resolve({ [Symbol.iterator]: () => new Map<string, { name: string; visible: boolean }>().entries(), setVisibility: vi.fn() });
    await rejected;
    expect(page.render).not.toHaveBeenCalled();
  });

  it('renders a high-detail region using translated page coordinates, without allocating the whole scaled sheet', async () => {
    const { page } = renderer(600, 400), loaded = await loadPdf(file());
    // Region suggestions carry explanatory metadata in addition to their bounds.
    const region = { x: 300, y: 150, width: 600, height: 300, reason: 'Connected plan linework' };
    const result = await loaded.renderRegion(1, region, 1800, 1200, true);
    expect([result.width, result.height, result.canvas.width, result.canvas.height]).toEqual([1200, 600, 1200, 600]);
    const options = page.render.mock.calls[0][0]!;
    expect([options.viewport.width, options.viewport.height]).toEqual([3600, 2400]);
    expect(options.transform).toEqual([1, 0, 0, 1, -600, -300]);
    expect(options.operationsFilter).toBeDefined();
    await loaded.dispose();
  });

  it('bounds region output and rejects invalid or out-of-page rectangles', async () => {
    const { page } = renderer(600, 900), loaded = await loadPdf(file());
    const region = { x: 100, y: 200, width: 100, height: 200 };
    const result = await loaded.renderRegion(1, region, 1600, 10000);
    expect([result.width, result.height]).toEqual([1200, 2400]);
    const calls = page.render.mock.calls.length;
    for (const bad of [{ ...region, x: -1 }, { ...region, width: 0 }, { ...region, y: NaN }, { ...region, x: 1590 }])
      await expect(loaded.renderRegion(1, bad, 1600)).rejects.toThrow();
    await expect(loaded.renderRegion(1, region, 0)).rejects.toThrow(/area/i);
    expect(page.render.mock.calls).toHaveLength(calls);
    await loaded.dispose();
  });

  it('shares cancellation between full-page and region renders', async () => {
    const { page } = renderer(600, 400), pending = deferred<void>();
    page.render.mockReturnValueOnce({ promise: pending.promise, cancel: vi.fn(() => pending.reject(Object.assign(new Error('cancelled'), { name: 'RenderingCancelledException' }))) });
    const loaded = await loadPdf(file()), first = loaded.renderRegion(1, { x: 300, y: 150, width: 600, height: 300 }, 1800);
    const rejected = expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(page.render).toHaveBeenCalledOnce());
    await loaded.renderPage(2); await rejected; await loaded.dispose();
  });

  it('returns named text bounds at the same preview scale using font ascent', async () => {
    const { page } = renderer(600, 400);
    page.getTextContent.mockResolvedValue({ items: [{ str: ' MEETING  201 ', dir: 'ltr', transform: [10, 0, 0, 10, 100, 300], width: 60, height: 10, fontName: 'f', hasEOL: true }], styles: { f: { ascent: .8, descent: -.2, vertical: false, fontFamily: 'sans-serif' } }, lang: 'en' });
    const loaded = await loadPdf(file()), boxes = await loaded.getText(1, 1800);
    expect(boxes).toEqual([{ text: 'MEETING 201', x: 300, y: 276, width: 180, height: 30, source: 'pdf' }]);
    expect(page.render).not.toHaveBeenCalled(); await loaded.dispose();
  });

  it('applies crop translation and quarter-turn rotation to text, including user-unit viewport scale', async () => {
    const { page } = renderer(600, 400);
    // A rotated crop whose lower-left is (50,20), in a two-unit PDF user space.
    page.getViewport = ({ scale }) => ({ width: 600 * scale, height: 400 * scale, scale, transform: [0, 2 * scale, 2 * scale, 0, -40 * scale, -100 * scale] });
    page.getTextContent.mockResolvedValue({ items: [{ str: 'Lobby', dir: 'ltr', transform: [10, 0, 0, 10, 100, 80], width: 30, height: 10, fontName: 'f', hasEOL: false }], styles: { f: { ascent: .8, descent: -.2, vertical: false, fontFamily: 'sans-serif' } }, lang: 'en' });
    const loaded = await loadPdf(file()), [box] = await loaded.getText(1, 600);
    expect(box.x).toBeCloseTo(116); expect(box.y).toBeCloseTo(100);
    expect(box.width).toBeCloseTo(20); expect(box.height).toBeCloseTo(60);
    await loaded.dispose();
  });

  it('does not publish stale text after disposal or a newer text request', async () => {
    const { page } = renderer(), pending = deferred<TextContent>();
    page.getTextContent.mockReturnValueOnce(pending.promise);
    const loaded = await loadPdf(file()), first = loaded.getText(1);
    const rejected = expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(page.getTextContent).toHaveBeenCalledOnce());
    expect(await loaded.getText(2)).toEqual([]);
    pending.resolve({ items: [], styles: {}, lang: null }); await rejected;
    await loaded.dispose(); await expect(loaded.getText(1)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('checks PDF bytes before loading the parser, rather than trusting the extension', async () => {
    await expect(loadPdf(file('this is not a PDF'))).rejects.toThrow(/PDF/i);
    expect(pdfjs.getDocument).not.toHaveBeenCalled();
  });

  it('rejects empty and oversized files before reading their contents', async () => {
    await expect(loadPdf(file(''))).rejects.toThrow(/empty/i);
    const oversized = { size: 50 * 1024 * 1024 + 1 } as globalThis.File;
    await expect(loadPdf(oversized)).rejects.toThrow(/50/);
  });

  it('passes local bytes to the parser and fits a rotated portrait page inside 2400 pixels', async () => {
    const { loading } = renderer(600, 900);
    const loaded = await loadPdf(file());
    expect(loaded.pageCount).toBe(2);
    const result = await loaded.renderPage(1, 10000);
    expect(result.width).toBe(1600);
    expect(result.height).toBe(2400);
    expect(result.canvas.width).toBe(1600);
    expect(result.canvas.height).toBe(2400);
    const options = pdfjs.getDocument.mock.calls[0][0];
    expect(options.data).toBeInstanceOf(Uint8Array);
    expect(options).not.toHaveProperty('url');
    expect(pdfjs.GlobalWorkerOptions.workerSrc).not.toMatch(/^https?:\/\//);
    await loaded.dispose();
    expect(result.canvas.width).toBe(0);
    expect(loading.destroy).toHaveBeenCalledOnce();
  });

  it('reports locked and damaged PDFs clearly and destroys failed loading tasks', async () => {
    for (const [name, message] of [['PasswordException', /password/i], ['InvalidPDFException', /damaged|invalid/i]] as const) {
      const loading = { promise: Promise.reject(Object.assign(new Error('library detail'), { name })), destroy: vi.fn(async () => {}) };
      pdfjs.getDocument.mockReturnValue(loading);
      await expect(loadPdf(file())).rejects.toThrow(message);
      expect(loading.destroy).toHaveBeenCalledOnce();
    }
  });

  it('omits text paint only in analysis mode, retaining vector walls, images and viewport dimensions', async () => {
    const { page } = renderer(900, 600);
    const loaded = await loadPdf(file());
    const preview = await loaded.renderPage(1, 1200);
    const normal = page.render.mock.calls[0][0]!;
    expect(normal.operationsFilter).toBeUndefined();
    expect(normal.annotationMode).toBeUndefined();
    const analysis = await loaded.renderPage(1, 1200, true);
    expect([analysis.width, analysis.height]).toEqual([preview.width, preview.height]);
    expect([analysis.canvas.width, analysis.canvas.height]).toEqual([1200, 800]);
    const options = page.render.mock.calls[1][0]!;
    expect(options.annotationMode).toBe(pdfjs.AnnotationMode.DISABLE);
    // Save/transform/stroke, image draws and state setters must remain executable.
    const operators: PDFOperatorList = { fnArray: [10, 12, 20, 44, 45, 46, 47, 85, 86, 91, 42], argsArray: [] };
    expect(operators.fnArray.map((_, index) => options.operationsFilter!(index, operators)))
      .toEqual([true, true, true, false, false, false, false, true, true, true, true]);
    await loaded.dispose();
  });

  it('rejects invalid page indices and preview widths before requesting a page', async () => {
    const { document } = renderer();
    const loaded = await loadPdf(file());
    for (const page of [0, 3, 1.5, NaN]) await expect(loaded.renderPage(page)).rejects.toThrow(/page/i);
    for (const width of [0, -1, NaN, Infinity]) await expect(loaded.renderPage(1, width)).rejects.toThrow(/width/i);
    expect(document.getPage).not.toHaveBeenCalled();
    await loaded.dispose();
  });

  it('cancels a previous render when the page changes and returns the latest page', async () => {
    const { page } = renderer();
    const pending = deferred<void>();
    page.render.mockReturnValueOnce({ promise: pending.promise, cancel: vi.fn(() => pending.reject(Object.assign(new Error('cancelled'), { name: 'RenderingCancelledException' }))) });
    const loaded = await loadPdf(file());
    const first = loaded.renderPage(1);
    const firstRejected = expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(page.render).toHaveBeenCalledOnce());
    const second = await loaded.renderPage(2);
    await firstRejected;
    expect(second.width).toBeGreaterThan(0);
    await loaded.dispose();
  });

  it('cannot revive a page request after disposal, and disposal is idempotent', async () => {
    const { page, document, loading } = renderer();
    const pending = deferred<typeof page>();
    document.getPage.mockReturnValueOnce(pending.promise);
    const loaded = await loadPdf(file());
    const rendering = loaded.renderPage(1);
    const rejected = expect(rendering).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(document.getPage).toHaveBeenCalledOnce());
    await loaded.dispose();
    pending.resolve(page);
    await rejected;
    await loaded.dispose();
    expect(loading.destroy).toHaveBeenCalledOnce();
    expect(page.render).not.toHaveBeenCalled();
    await expect(loaded.renderPage(1)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('settles an in-flight render before destroying its document', async () => {
    const { page, loading } = renderer();
    const pending = deferred<void>();
    page.render.mockReturnValueOnce({ promise: pending.promise, cancel: vi.fn(() => pending.reject(Object.assign(new Error('cancelled'), { name: 'RenderingCancelledException' }))) });
    const loaded = await loadPdf(file());
    const rendering = loaded.renderPage(1);
    const rejected = expect(rendering).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(page.render).toHaveBeenCalledOnce());
    await loaded.dispose();
    await rejected;
    expect(page.cleanup).toHaveBeenCalledOnce();
    expect(loading.destroy).toHaveBeenCalledOnce();
  });

  it('does not allocate a canvas for a page with invalid dimensions', async () => {
    const { page } = renderer(Infinity, 900);
    const loaded = await loadPdf(file());
    await expect(loaded.renderPage(1)).rejects.toThrow(/displayed/i);
    expect(page.render).not.toHaveBeenCalled();
    await loaded.dispose();
  });
});
