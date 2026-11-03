import type { PDFDocumentLoadingTask, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import { extractVectorPaths, type VectorPage } from './pdfVector';
import { filterAnalysisLayers, listPageLayers, pageLayerIds, selectedLayerPaintMask, type AnalysisLayers, type FurnitureLayers, type PdfLayer } from './pdfLayers';
export type { PdfLayer } from './pdfLayers';
type RenderParameters = Parameters<PDFPageProxy['render']>[0];

/** Local preview limits: 50 MiB input; at most 2400 pixels on either canvas edge. */
export const MAX_PDF_BYTES = 50 * 1024 * 1024;
const MAX_PREVIEW_EDGE = 2400;

export interface RenderedPdfPage {
  canvas: HTMLCanvasElement;
  /** PDF.js viewport pixels, top-left origin, with the page's rotation applied. */
  width: number;
  height: number;
  /** Analysis-only layer exclusions. Unknown and unlayered objects may still contain non-wall ink. */
  analysisLayers?: AnalysisLayers;
  furnitureLayers?: FurnitureLayers;
}

export interface PdfRegion { x: number; y: number; width: number; height: number }
/** Text bounds use the same rotated, cropped, top-left page coordinates as the preview. */
export interface TextBox extends PdfRegion { text: string; source: 'pdf' | 'ocr'; confidence?: number }

export interface LoadedPdf {
  readonly pageCount: number;
  /** A new request cancels any previous request. omitText makes an analysis raster; scanned text remains. */
  renderPage(pageNumber: number, maxWidth?: number, omitText?: boolean): Promise<RenderedPdfPage>;
  /** Render only a selected part of the preview, preserving detail on large sheets. */
  renderRegion(pageNumber: number, region: PdfRegion, referenceWidth: number, maxWidth?: number, omitText?: boolean): Promise<RenderedPdfPage>;
  /** Same geometry analysis with extra page-layer exclusions selected by the user. */
  renderAnalysisRegion(pageNumber: number, region: PdfRegion, referenceWidth: number, maxWidth?: number, hiddenLayerIds?: string[]): Promise<RenderedPdfPage>;
  /** Selected layer paint only. Defaults to visible, explicitly named furniture/fixture layers. */
  renderFurnitureRegion(pageNumber: number, region: PdfRegion, referenceWidth: number, maxWidth?: number, layerIds?: string[]): Promise<RenderedPdfPage>;
  getLayers(pageNumber: number): Promise<PdfLayer[]>;
  getVectors(pageNumber: number, maxWidth?: number): Promise<VectorPage>;
  getText(pageNumber: number, maxWidth?: number): Promise<TextBox[]>;
  /** Releases the worker, document, page resources, and preview canvas. Idempotent. */
  dispose(): Promise<void>;
}

// These are URLs to Vite-emitted assets, not remote services. The files themselves
// are fetched only when a PDF needs a CMap, standard font, or image decoder.
const binaryAssets = import.meta.glob<string>([
  '../../../../../node_modules/pdfjs-dist/cmaps/*.bcmap',
  '../../../../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}',
  '../../../../../node_modules/pdfjs-dist/wasm/*.{wasm,js}',
], { query: '?url', import: 'default', eager: true });
const assetFolders: Record<string, string> = {
  cMapUrl: 'cmaps', standardFontDataUrl: 'standard_fonts', wasmUrl: 'wasm',
};

class LocalPdfAssets {
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const folder = assetFolders[kind];
    const url = folder && binaryAssets[`../../../../../node_modules/pdfjs-dist/${folder}/${filename}`];
    if (!url) throw new Error('A required PDF font or image resource is unavailable.');
    const response = await fetch(url);
    if (!response.ok) throw new Error('A required PDF font or image resource could not be loaded.');
    return new Uint8Array(await response.arrayBuffer());
  }
}

const cancelled = () => Object.assign(new Error('PDF preview cancelled.'), { name: 'AbortError' });
const errorName = (error: unknown): string => error && typeof error === 'object' && 'name' in error ? String(error.name) : '';

function loadError(error: unknown): Error {
  if (errorName(error) === 'PasswordException') {
    return new Error('This PDF requires a password. Save an unlocked copy and choose it again.');
  }
  if (errorName(error) === 'InvalidPDFException') {
    return new Error('This PDF is damaged or invalid. Export a new PDF and try again.');
  }
  return new Error('This PDF could not be opened. Try exporting a new PDF from the original drawing.');
}

/** Parses only the selected file's bytes. No PDF contents are uploaded. */
export async function loadPdf(file: File): Promise<LoadedPdf> {
  if (!file.size) throw new Error('This PDF is empty. Choose a PDF containing a floor plan.');
  if (file.size > MAX_PDF_BYTES) throw new Error('This PDF exceeds the 50 MiB limit. Export fewer pages or a smaller PDF.');
  let bytes: Uint8Array;
  try {
    // PDF.js accepts a header within the first 1024 bytes, including files with
    // a leading byte-order mark. File extensions and MIME types are not proof.
    const header = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer());
    if (!/%PDF-\d\.\d/.test(header)) throw new Error('not-pdf');
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch (error) {
    if (error instanceof Error && error.message === 'not-pdf') throw new Error('This file is not a PDF. Choose a valid PDF drawing.');
    throw new Error('This file could not be read. Choose the PDF again.');
  }

  let loading: PDFDocumentLoadingTask | undefined;
  try {
    // Keep the parser and its worker out of the landing page's initial bundle.
    const [pdfjs, worker] = await Promise.all([
      import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    loading = pdfjs.getDocument({
      data: bytes,
      BinaryDataFactory: LocalPdfAssets,
      useWorkerFetch: false,
      // Bound image conversion canvases as well as the visible preview canvas.
      canvasMaxAreaInBytes: MAX_PREVIEW_EDGE * MAX_PREVIEW_EDGE * 4,
      stopAtErrors: true,
    });
    const pdf = await loading.promise;
    const task = loading;
    let disposed = false;
    let request = 0;
    let active: RenderTask | undefined;
    let preview: HTMLCanvasElement | undefined;
    let disposal: Promise<void> | undefined;

    let textRequest = 0, layersRequest = 0, vectorRequest = 0;
    const render = async (pageNumber: number, maxWidth = 1800, omitText = false, crop?: { region: PdfRegion; referenceWidth: number }, selection?: { furniture: boolean; ids?: string[] }): Promise<RenderedPdfPage> => {
        if (disposed) throw cancelled();
        if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) {
          throw new Error(`Choose a page from 1 to ${pdf.numPages}.`);
        }
        if (!Number.isFinite(maxWidth) || maxWidth <= 0) throw new Error('The PDF preview width must be a positive number.');
        if (crop && (!Number.isFinite(crop.referenceWidth) || crop.referenceWidth <= 0 ||
          ![crop.region.x, crop.region.y, crop.region.width, crop.region.height].every(Number.isFinite) || crop.region.x < 0 || crop.region.y < 0 || crop.region.width <= 0 || crop.region.height <= 0))
          throw new Error('Choose a valid rectangular plan area within the page.');
        const thisRequest = ++request;
        const previous = active;
        previous?.cancel();
        if (previous) await previous.promise.catch(() => {});
        const checkCurrent = () => { if (disposed || thisRequest !== request) throw cancelled(); };
        let page: PDFPageProxy | undefined;
        let render: RenderTask | undefined;
        let canvas: HTMLCanvasElement | undefined;
        try {
          checkCurrent();
          page = await pdf.getPage(pageNumber);
          checkCurrent();
          const base = page.getViewport({ scale: 1 });
          if (![base.width, base.height].every((value) => Number.isFinite(value) && value > 0)) {
            throw new Error('Invalid page dimensions.');
          }
          let scale = Math.min(maxWidth / base.width, MAX_PREVIEW_EDGE / base.width, MAX_PREVIEW_EDGE / base.height);
          let translated: number[] | undefined, width: number | undefined, height: number | undefined;
          if (crop) {
            const referenceScale = Math.min(crop.referenceWidth / base.width, MAX_PREVIEW_EDGE / base.width, MAX_PREVIEW_EDGE / base.height);
            const reference = page.getViewport({ scale: referenceScale }), region = crop.region;
            if (region.x + region.width > reference.width + .001 || region.y + region.height > reference.height + .001)
              throw new Error('The selected plan area extends outside the page.');
            const factor = Math.min(maxWidth / region.width, MAX_PREVIEW_EDGE / region.width, MAX_PREVIEW_EDGE / region.height);
            scale = referenceScale * factor; width = region.width * factor; height = region.height * factor;
            translated = [1, 0, 0, 1, -region.x * factor, -region.y * factor];
          }
          const viewport = page.getViewport({ scale });
          width ??= viewport.width; height ??= viewport.height;
          canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.min(MAX_PREVIEW_EDGE, Math.ceil(width)));
          canvas.height = Math.max(1, Math.min(MAX_PREVIEW_EDGE, Math.ceil(height)));
          // PDF.js creates a fresh OptionalContentConfig per request. Only this analysis
          // config changes; the normal drawing preview and OCR retain original visibility.
          let analysisLayers: AnalysisLayers | undefined;
          let furnitureLayers: FurnitureLayers | undefined, furniturePaint: boolean[] | undefined;
          let optionalContentConfigPromise: RenderParameters['optionalContentConfigPromise'];
          if (omitText) {
            const [config, operators] = await Promise.all([pdf.getOptionalContentConfig(), page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })]);
            checkCurrent();
            const usedOnPage = pageLayerIds(operators.fnArray, operators.argsArray, pdfjs.OPS.beginMarkedContentProps);
            if (selection?.furniture) {
              const layers = listPageLayers(config, usedOnPage);
              const ids = new Set(selection.ids ?? layers.filter(layer => layer.visible && ['furniture', 'fixture'].includes(layer.kind)).map(layer => layer.id));
              const selected = layers.filter(layer => ids.has(layer.id));
              for (const layer of selected) config.setVisibility(layer.id, true, false);
              furnitureLayers = { used: selected.length > 0, selected: selected.map(layer => layer.name) };
              furniturePaint = selectedLayerPaintMask(operators.fnArray, operators.argsArray, new Set(selected.map(layer => layer.id)), pdfjs.OPS);
            } else analysisLayers = filterAnalysisLayers(config, usedOnPage, new Set(selection?.ids));
            optionalContentConfigPromise = Promise.resolve(config);
          }
          // Keep PDF.js in charge of transforms, clipping, paths and scanned images.
          // Text objects are omitted too; labels drawn as pixels remain.
          const textPaint = omitText ? new Set([pdfjs.OPS.showText, pdfjs.OPS.showSpacedText,
            pdfjs.OPS.nextLineShowText, pdfjs.OPS.nextLineSetSpacingShowText]) : null;
          const paintOps = new Set([pdfjs.OPS.stroke, pdfjs.OPS.closeStroke, pdfjs.OPS.fill, pdfjs.OPS.eoFill,
            pdfjs.OPS.fillStroke, pdfjs.OPS.eoFillStroke, pdfjs.OPS.closeFillStroke, pdfjs.OPS.closeEOFillStroke,
            pdfjs.OPS.shadingFill, pdfjs.OPS.endInlineImage, pdfjs.OPS.paintXObject, pdfjs.OPS.paintImageMaskXObject,
            pdfjs.OPS.paintImageMaskXObjectGroup, pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject,
            pdfjs.OPS.paintInlineImageXObjectGroup, pdfjs.OPS.paintImageXObjectRepeat, pdfjs.OPS.paintImageMaskXObjectRepeat,
            pdfjs.OPS.paintSolidColorImageMask, pdfjs.OPS.rawFillPath]);
          render = page.render({ canvas, viewport, background: '#ffffff', ...(translated ? { transform: translated } : {}), ...(textPaint ? {
            annotationMode: pdfjs.AnnotationMode.DISABLE,
            optionalContentConfigPromise,
            operationsFilter: (index, operatorList) => {
              const fn = operatorList.fnArray[index];
              if (textPaint.has(fn)) return false;
              if (!furniturePaint || furniturePaint[index]) return true;
              // Preserve transforms, state, groups and clipping-only paths. PDF.js 6
              // combines a path and its paint/endPath operation in constructPath.
              if (fn === pdfjs.OPS.constructPath) return !paintOps.has(operatorList.argsArray[index]?.[0]);
              return !paintOps.has(fn);
            },
          } : {}) });
          active = render;
          await render.promise;
          checkCurrent();
          if (preview) { preview.width = 0; preview.height = 0; }
          preview = canvas;
          return { canvas, width, height, ...(analysisLayers ? { analysisLayers } : {}), ...(furnitureLayers ? { furnitureLayers } : {}) };
        } catch (error) {
          if (canvas) { canvas.width = 0; canvas.height = 0; }
          if (disposed || thisRequest !== request || ['AbortError', 'RenderingCancelledException'].includes(errorName(error))) throw cancelled();
          throw new Error('This PDF page could not be displayed. Try another page or export a new PDF.');
        } finally {
          if (active === render) active = undefined;
          page?.cleanup();
        }
      };
    return {
      pageCount: pdf.numPages,
      renderPage: (pageNumber, maxWidth = 1800, omitText = false) => render(pageNumber, maxWidth, omitText),
      renderRegion: (pageNumber, region, referenceWidth, maxWidth = 1800, omitText = false) => render(pageNumber, maxWidth, omitText, { region, referenceWidth }),
      renderAnalysisRegion: (pageNumber, region, referenceWidth, maxWidth = 1800, hiddenLayerIds) => render(pageNumber, maxWidth, true, { region, referenceWidth }, { furniture: false, ids: hiddenLayerIds }),
      renderFurnitureRegion: (pageNumber, region, referenceWidth, maxWidth = 1800, layerIds) => render(pageNumber, maxWidth, true, { region, referenceWidth }, { furniture: true, ids: layerIds }),
      async getVectors(pageNumber, maxWidth = 1800) {
        if (disposed) throw cancelled();
        if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) throw new Error(`Choose a page from 1 to ${pdf.numPages}.`);
        if (!Number.isFinite(maxWidth) || maxWidth <= 0) throw new Error('The PDF preview width must be a positive number.');
        const thisRequest = ++vectorRequest;
        const checkCurrent = () => { if (disposed || thisRequest !== vectorRequest) throw cancelled(); };
        const page = await pdf.getPage(pageNumber); checkCurrent();
        const base = page.getViewport({scale:1});
        const scale = Math.min(maxWidth/base.width,MAX_PREVIEW_EDGE/base.width,MAX_PREVIEW_EDGE/base.height);
        // getOperatorList uses PDF.js's separate operator-list cache, so rendering
        // cannot replace these numeric paths with opaque Path2D objects.
        const [operators, config] = await Promise.all([page.getOperatorList({annotationMode:pdfjs.AnnotationMode.DISABLE}),pdf.getOptionalContentConfig()]);
        checkCurrent();
        return extractVectorPaths(operators,pdfjs.OPS,page.getViewport({scale}),config);
      },
      async getLayers(pageNumber) {
        if (disposed) throw cancelled();
        if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) throw new Error(`Choose a page from 1 to ${pdf.numPages}.`);
        const thisRequest = ++layersRequest;
        const checkCurrent = () => { if (disposed || thisRequest !== layersRequest) throw cancelled(); };
        const page = await pdf.getPage(pageNumber); checkCurrent();
        const [config, operators] = await Promise.all([pdf.getOptionalContentConfig(), page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE })]); checkCurrent();
        return listPageLayers(config, pageLayerIds(operators.fnArray, operators.argsArray, pdfjs.OPS.beginMarkedContentProps));
      },
      async getText(pageNumber, maxWidth = 1800) {
        if (disposed) throw cancelled();
        if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) throw new Error(`Choose a page from 1 to ${pdf.numPages}.`);
        if (!Number.isFinite(maxWidth) || maxWidth <= 0) throw new Error('The PDF preview width must be a positive number.');
        const thisRequest = ++textRequest;
        const checkCurrent = () => { if (disposed || thisRequest !== textRequest) throw cancelled(); };
        try {
          const page = await pdf.getPage(pageNumber); checkCurrent();
          const base = page.getViewport({ scale: 1 });
          if (![base.width, base.height].every(value => Number.isFinite(value) && value > 0)) throw new Error('Invalid page dimensions.');
          const scale = Math.min(maxWidth / base.width, MAX_PREVIEW_EDGE / base.width, MAX_PREVIEW_EDGE / base.height);
          const viewport = page.getViewport({ scale }), content = await page.getTextContent(); checkCurrent();
          const boxes: TextBox[] = [], pageScale = Math.hypot(viewport.transform[0], viewport.transform[1]);
          for (const item of content.items) {
            if (!('str' in item) || !item.str.trim()) continue;
            const tx = pdfjs.Util.transform(viewport.transform, item.transform), style = content.styles[item.fontName];
            if (!tx.every(Number.isFinite)) continue;
            const vertical = style?.vertical ?? false, angle = Math.atan2(tx[1], tx[0]) + (vertical ? Math.PI / 2 : 0);
            const height = Math.hypot(tx[2], tx[3]), width = Math.abs(vertical ? item.height : item.width) * pageScale;
            if (!(height > 0 && width > 0 && Number.isFinite(height) && Number.isFinite(width))) continue;
            const ascent = height * (Number.isFinite(style?.ascent) ? style.ascent : Number.isFinite(style?.descent) ? 1 + style.descent : .8);
            const c = Math.cos(angle), s = Math.sin(angle), left = tx[4] + ascent * s, top = tx[5] - ascent * c;
            const xs = [left, left + width * c, left - height * s, left + width * c - height * s];
            const ys = [top, top + width * s, top + height * c, top + width * s + height * c];
            const x = Math.max(0, Math.min(...xs)), y = Math.max(0, Math.min(...ys));
            const right = Math.min(viewport.width, Math.max(...xs)), bottom = Math.min(viewport.height, Math.max(...ys));
            if (right > x && bottom > y) boxes.push({ text: item.str.replace(/\s+/g, ' ').trim(), x, y, width: right - x, height: bottom - y, source: 'pdf' });
          }
          return boxes;
        } catch (error) {
          if (disposed || thisRequest !== textRequest || errorName(error) === 'AbortError') throw cancelled();
          throw new Error('The PDF text could not be read. Room names can still be entered manually.');
        }
      },
      dispose() {
        if (disposal) return disposal;
        disposed = true;
        request++; textRequest++; layersRequest++;
        const pending = active;
        pending?.cancel();
        if (preview) { preview.width = 0; preview.height = 0; preview = undefined; }
        disposal = (async () => {
          if (pending) await pending.promise.catch(() => {});
          await task.destroy();
        })();
        return disposal;
      },
    };
  } catch (error) {
    await loading?.destroy().catch(() => {});
    throw loadError(error);
  }
}
