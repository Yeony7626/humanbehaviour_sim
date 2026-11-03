import type { Page as OcrPage } from 'tesseract.js';

export interface OcrTextBox {
  text: string; x: number; y: number; width: number; height: number; source: 'ocr'; confidence: number;
}
export interface PlanOcrOptions { signal?: AbortSignal; onProgress?: (progress: number) => void }
const abortError = () => Object.assign(new Error('Reading plan labels was cancelled.'), { name: 'AbortError' });

/** English OCR, local to this browser. Returned coordinates refer to the input canvas, not the PDF page. */
export async function recognizePlanText(canvas: HTMLCanvasElement, options: PlanOcrOptions = {}): Promise<OcrTextBox[]> {
  if (options.signal?.aborted) throw abortError();
  if (!Number.isInteger(canvas.width) || !Number.isInteger(canvas.height) || canvas.width < 1 || canvas.height < 1 ||
      canvas.width > 2400 || canvas.height > 2400) throw new Error('Use a plan-label preview no larger than 2,400 pixels per side.');
  const width = canvas.width, height = canvas.height;
  const root = new URL(`${import.meta.env.BASE_URL}ocr/`, window.location.href).href;
  // Tesseract 7's public createWorker resolves only after initialization. Owning its
  // native worker lets cancellation terminate core/language startup as well as recognition.
  // This is the protocol used by the exact pinned package's src/createWorker.js.
  const worker = new Worker(`${root}worker.min.js`);
  let count = 0, stopped: Error | undefined;
  const pending = new Map<string, { resolve: (data: unknown) => void; reject: (error: Error) => void }>();
  const fail = (error: Error) => {
    if (stopped) return;
    stopped = error; worker.terminate();
    for (const waiter of pending.values()) waiter.reject(error);
    pending.clear();
  };
  const abort = () => fail(abortError());
  options.signal?.addEventListener('abort', abort, { once: true });
  const timeout = window.setTimeout(() => fail(new Error('Reading scanned labels took too long. Use a tighter plan area or enter the names manually.')), 60_000);
  worker.onerror = () => fail(new Error('The local text reader could not start. You can still enter room names manually.'));
  worker.onmessage = ({ data }: MessageEvent<{ jobId: string; status: string; data: unknown }>) => {
    if (stopped) return;
    if (data.status === 'progress') {
      const progress = data.data as { status?: string; progress?: number };
      if (progress.status === 'recognizing text' && typeof progress.progress === 'number') options.onProgress?.(.2 + .8 * Math.max(0, Math.min(1, progress.progress)));
      return;
    }
    const waiter = pending.get(data.jobId); if (!waiter) return;
    pending.delete(data.jobId);
    if (data.status === 'resolve') waiter.resolve(data.data);
    else waiter.reject(new Error('The local text reader could not read this image. Try a clearer plan area or edit room names manually.'));
  };
  const job = (action: string, payload: unknown) => new Promise<unknown>((resolve, reject) => {
    if (stopped) { reject(stopped); return; }
    const jobId = `plan-ocr-${++count}`;
    pending.set(jobId, { resolve, reject });
    worker.postMessage({ workerId: 'plan-ocr', jobId, action, payload });
  });
  try {
    options.onProgress?.(0);
    await job('load', { options: { lstmOnly: true, corePath: root, logging: false } });
    await job('loadLanguage', { langs: 'eng', options: { langPath: root, cacheMethod: 'none', gzip: true, lstmOnly: true } });
    await job('initialize', { langs: 'eng', oem: 1, config: {} });
    await job('setParameters', { params: { tessedit_pageseg_mode: '11', preserve_interword_spaces: '1', user_defined_dpi: '300' } });
    options.onProgress?.(.2);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('The plan-label image could not be read.')), 'image/png'));
    if (stopped) throw stopped;
    const image = new Uint8Array(await blob.arrayBuffer());
    const data = await job('recognize', { image, options: { rotateAuto: false }, output: { text: true, blocks: true } }) as OcrPage;
    if (stopped) throw stopped;
    const boxes: OcrTextBox[] = [];
    for (const block of data.blocks ?? []) for (const paragraph of block.paragraphs ?? []) for (const line of paragraph.lines ?? []) {
      const text = line.text?.replace(/\s+/g, ' ').trim(), box = line.bbox;
      if (!text || !box || ![box.x0, box.y0, box.x1, box.y1, line.confidence].every(Number.isFinite)) continue;
      const x = Math.max(0, box.x0), y = Math.max(0, box.y0), right = Math.min(width, box.x1), bottom = Math.min(height, box.y1);
      if (right <= x || bottom <= y) continue;
      boxes.push({ text, x, y, width: right - x, height: bottom - y, source: 'ocr', confidence: Math.max(0, Math.min(100, line.confidence)) });
    }
    options.onProgress?.(1);
    return boxes;
  } finally {
    clearTimeout(timeout); options.signal?.removeEventListener('abort', abort); worker.terminate(); pending.clear();
  }
}
