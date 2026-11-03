import { detectRooms, type DetectionImage, type DetectionOptions } from './detectRooms';
import { suggestPlanRegions } from './sheetRegions';
import type { TextBox } from './pdfDocument';
import { extractFurniture } from './detectFurniture';
import { detectVectorPlan } from './vectorPlan';
import type { VectorPath } from './pdfVector';
import type { VectorWallOptions } from './vectorWalls';

self.onmessage = (event: MessageEvent<{ kind: 'rooms'; image: DetectionImage; options: DetectionOptions } | { kind: 'regions'; image: DetectionImage; texts: TextBox[] } | { kind: 'furniture'; image: DetectionImage; options: { metresPerPixel: number } } | {kind:'vector-plan';paths:VectorPath[];options:Required<VectorWallOptions>}>) => {
  try { self.postMessage({ result: event.data.kind==='vector-plan'?detectVectorPlan(event.data.paths,event.data.options):event.data.kind === 'regions' ? suggestPlanRegions(event.data.image, event.data.texts) : event.data.kind === 'furniture' ? extractFurniture(event.data.image, event.data.options) : detectRooms(event.data.image, event.data.options) }); }
  catch { self.postMessage({ error: 'Room detection could not read this drawing. Try a clearer page or use the drawing tools.' }); }
};
