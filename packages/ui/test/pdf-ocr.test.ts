import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recognizePlanText } from '../src/import/pdf/ocr';

type Packet = { jobId: string; action: string; payload: any };
const recognized = { blocks: [{ paragraphs: [{ lines: [
  { text: ' MEETING\n101 ', confidence: 93, bbox: { x0: 15, y0: 24, x1: 130, y1: 48 } },
  { text: 'outside', confidence: 70, bbox: { x0: 1200, y0: 0, x1: 1300, y1: 10 } },
] }] }] };
class OcrWorker {
  static instances: OcrWorker[] = [];
  static pause = false;
  static rejectAction = '';
  onmessage?: (event: { data: unknown }) => void;
  onerror?: () => void;
  calls: Packet[] = [];
  terminate = vi.fn();
  constructor(readonly url: string) { OcrWorker.instances.push(this); }
  postMessage(packet: Packet) {
    this.calls.push(packet);
    if (OcrWorker.pause) return;
    queueMicrotask(() => this.onmessage?.({ data: { jobId: packet.jobId, status: packet.action === OcrWorker.rejectAction ? 'reject' : 'resolve', data: packet.action === 'recognize' ? recognized : {} } }));
  }
}
const canvas = (width = 1000, height = 700) => ({ width, height,
  toBlob(callback: (blob: Blob | null) => void) { callback(new Blob(['original scan bytes'], { type: 'image/png' })); },
}) as HTMLCanvasElement;

beforeEach(() => {
  OcrWorker.instances = []; OcrWorker.pause = false; OcrWorker.rejectAction = '';
  vi.stubGlobal('Worker', OcrWorker);
  vi.stubGlobal('window', { location: { href: 'http://localhost:5175/?panel=import' }, setTimeout: globalThis.setTimeout });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('local scanned plan label OCR', () => {
  it('uses local assets, actual OCR protocol and returns bounded line boxes', async () => {
    const progress = vi.fn();
    const result = await recognizePlanText(canvas(), { onProgress: progress });
    expect(result).toEqual([{ text: 'MEETING 101', x: 15, y: 24, width: 115, height: 24, source: 'ocr', confidence: 93 }]);
    const worker = OcrWorker.instances[0];
    expect(worker.url).toBe('http://localhost:5175/ocr/worker.min.js');
    expect(worker.calls.map(call => call.action)).toEqual(['load', 'loadLanguage', 'initialize', 'setParameters', 'recognize']);
    expect(worker.calls[0].payload.options.corePath).toBe('http://localhost:5175/ocr/');
    expect(worker.calls[1].payload.options.langPath).toBe('http://localhost:5175/ocr/');
    expect(worker.calls[4].payload.image).toBeInstanceOf(Uint8Array);
    expect(worker.calls[4].payload.output.blocks).toBe(true);
    expect(progress).toHaveBeenLastCalledWith(1);
    expect(worker.terminate).toHaveBeenCalled();
  });

  it('does not start for oversized, empty or already cancelled previews', async () => {
    await expect(recognizePlanText(canvas(2401))).rejects.toThrow('2,400');
    await expect(recognizePlanText(canvas(0))).rejects.toThrow('2,400');
    const abort = new AbortController(); abort.abort();
    await expect(recognizePlanText(canvas(), { signal: abort.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(OcrWorker.instances).toHaveLength(0);
  });

  it('terminates immediately when cancelled during core startup', async () => {
    OcrWorker.pause = true;
    const abort = new AbortController(), reading = recognizePlanText(canvas(), { signal: abort.signal });
    abort.abort();
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' });
    expect(OcrWorker.instances[0].terminate).toHaveBeenCalled();
    expect(OcrWorker.instances[0].calls).toHaveLength(1);
  });

  it('terminates and reports a resource or recognition failure', async () => {
    OcrWorker.rejectAction = 'loadLanguage';
    await expect(recognizePlanText(canvas())).rejects.toThrow('clearer plan');
    expect(OcrWorker.instances[0].terminate).toHaveBeenCalled();
    expect(OcrWorker.instances[0].calls.map(call => call.action)).not.toContain('recognize');
  });

  it('times out a stalled startup and frees its worker', async () => {
    vi.useFakeTimers(); vi.stubGlobal('window', { location: { href: 'http://localhost:5175/' }, setTimeout: globalThis.setTimeout });
    OcrWorker.pause = true;
    const reading = recognizePlanText(canvas());
    const rejection = expect(reading).rejects.toThrow('took too long');
    await vi.advanceTimersByTimeAsync(60_000); await rejection;
    expect(OcrWorker.instances[0].terminate).toHaveBeenCalled();
  });
});
