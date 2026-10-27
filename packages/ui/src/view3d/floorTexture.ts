// Floor drape of the 3D view: the 2D PlanRenderer painted offscreen at true scale (rooms, field layers, design-question
// overlays, finding pins) and used as the floor texture, so 3D shows the same evidence as 2D, drawn by the same code.
// People are 3D figures, so the actor and heading marks are left off the drape.
import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import type { RunSession } from '../app/session';
import { PlanRenderer, type DesignOverlay, type LayerState } from '../view/PlanRenderer';
import type { VgaResult } from '../layers/syntaxOverlay';
import type { Box } from '../view/transform';
import type { Plan } from '@behavior-sim/sim-core';

/** A: logical plan px per metre of the drape (label and marker sizes as in a 2D view at this zoom; desk-marker text
 *  shows from 14, encounter counts from 22, layers/design.ts) and the max texture side. */
export const DRAPE_PPM = 22;
export const MAX_TEX_PX = 4096;

/** True when a layer setting changes with the playhead (the drape must be repainted while the replay moves). */
export function timeDependent(L: LayerState): boolean {
  const windowed = L.window === 'hour' && (L.field === 'dwell' || L.field === 'density' || L.field === 'flow' || L.encounters || L.doorCounts);
  return L.field === 'los' || L.queues || L.livePairs || windowed;
}

export class FloorDrape {
  readonly renderer: PlanRenderer;
  readonly texture: CanvasTexture;
  /** Plan box covered by the texture (metres), snapped to whole logical px. */
  readonly box: Box;

  constructor(session: RunSession, level: number, bbox: Box, anisotropy = 1, plan?: Plan) {
    const canvas = document.createElement('canvas');
    const r = new PlanRenderer(canvas);
    const m = 0.5, W = bbox.x1 - bbox.x0 + 2 * m, H = bbox.y1 - bbox.y0 + 2 * m;
    const ppm = Math.min(DRAPE_PPM, MAX_TEX_PX / Math.max(W, H));
    const wpx = Math.ceil(W * ppm), hpx = Math.ceil(H * ppm);
    const k = Math.max(1, Math.min(2, Math.floor(MAX_TEX_PX / Math.max(wpx, hpx)))); // backing-store multiplier
    this.box = { x0: bbox.x0 - m, y0: bbox.y1 + m - hpx / ppm, x1: bbox.x0 - m + wpx / ppm, y1: bbox.y1 + m };
    r.width = wpx; r.height = hpx; canvas.width = wpx * k; canvas.height = hpx * k; // render() takes dpr = canvas.width / width
    r.view = { scale: ppm, ox: this.box.x0, oy: this.box.y1 };
    r.session = session; r.plan = plan ?? null; r.level = level; r.scaleBar = false; r.conventions = true;
    this.renderer = r;
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = anisotropy;
    this.texture.minFilter = LinearMipmapLinearFilter;
  }

  draw(layers: LayerState, design: DesignOverlay | undefined, vga: Map<string, VgaResult>) {
    const r = this.renderer;
    r.layers = { ...layers, actors: false, headings: false, trails: false };
    if (design) r.design = design;
    r.vga = vga;
    r.render();
    this.texture.needsUpdate = true;
  }

  dispose() { this.texture.dispose(); }
}
