import type { DetectionImage, DetectionOptions, DetectionResult } from './detectRooms';
import type { TextBox } from './pdfDocument';
import type { RegionResult } from './sheetRegions';
import type { FurnitureResult } from './detectFurniture';
import type { VectorPath } from './pdfVector';
import type { VectorWallOptions } from './vectorWalls';
import type { VectorPlanResult } from './vectorPlan';

type RoomTask = { kind: 'rooms'; image: DetectionImage; options: DetectionOptions };
type RegionTask = { kind: 'regions'; image: DetectionImage; texts: TextBox[] };
type FurnitureTask = { kind: 'furniture'; image: DetectionImage; options: { metresPerPixel: number } };
type VectorTask = { kind:'vector-plan'; paths:VectorPath[]; options:Required<VectorWallOptions> };
export function analyseDrawing(task: RoomTask, signal: AbortSignal): Promise<DetectionResult>;
export function analyseDrawing(task: RegionTask, signal: AbortSignal): Promise<RegionResult>;
export function analyseDrawing(task: FurnitureTask, signal: AbortSignal): Promise<FurnitureResult>;
export function analyseDrawing(task: VectorTask, signal: AbortSignal): Promise<VectorPlanResult>;
export function analyseDrawing(task: RoomTask | RegionTask | FurnitureTask | VectorTask, signal: AbortSignal): Promise<DetectionResult | RegionResult | FurnitureResult | VectorPlanResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('Drawing analysis cancelled.', 'AbortError')); return; }
    const worker = new Worker(new URL('./detection.worker.ts', import.meta.url), { type: 'module' });
    const clean = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); worker.terminate(); };
    const abort = () => { clean(); reject(new DOMException('Drawing analysis cancelled.', 'AbortError')); };
    const timer = window.setTimeout(() => { clean(); reject(new Error('This sheet is too complex to inspect automatically. Choose a smaller plan area or use the drawing tools.')); }, 20_000);
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = event => { clean(); event.data.error ? reject(new Error(event.data.error)) : resolve(event.data.result); };
    worker.onerror = () => { clean(); reject(new Error('The drawing could not be analysed. Adjust the plan area or add rooms manually.')); };
    worker.postMessage(task, 'image' in task ? [task.image.data.buffer] : []);
  });
}
