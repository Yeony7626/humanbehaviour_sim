// Animated flow layers in 3D (P6 legibility fix): per level two transparent planes painted by the same 2D painter
// (layers/movement.ts) at true scale, repainted on every animation tick. Lighter than repainting the drape: the drape
// keeps the plan, these canvases only carry flows, ribbons and heat.
// P6 visual review round 4 (R4-FIX10b): the lines are flat floor ribbons on the slab, lifted 0.1 m, at 40 % of their 2D
// width and alpha 0.6, only the links above 25 % of the scale top (no solid blob); the door arrows are raised chevrons
// on a second plane at 1.2 m.
import { CanvasTexture, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import type { Plan } from '@behavior-sim/sim-core';
import { drawMovement, drawPresence, type MovementOverlay } from '../layers/movement';
import type { Box } from '../view/transform';

/** A: plan px per metre of the overlay (≤ 2048 px side): lines and labels as in a 2D view at this zoom. */
export const OVERLAY_PPM = 16;
const MAX_PX = 2048;
/** Floor ribbons (R4-FIX10b): height above the slab [m], width share of the 2D line, alpha, and the share of the scale
 *  top under which a link is not drawn; door chevrons on a plane at DOOR_Z_M. */
export const FLOOR_Z_M = 0.1, RIBBON_WIDTH_K = 0.4, RIBBON_ALPHA = 0.6, RIBBON_MIN_SHARE = 0.25, DOOR_Z_M = 1.2;

class Layer {
  readonly mesh: Mesh; readonly canvas: HTMLCanvasElement; readonly texture: CanvasTexture;
  constructor(w: number, h: number, ppm: number, box: Box, z: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w; this.canvas.height = h;
    this.texture = new CanvasTexture(this.canvas); this.texture.colorSpace = SRGBColorSpace;
    // depthTest off: the flows are never hidden by a (cut) wall or a desk (R2F9c).
    const mat = new MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false, depthTest: false, side: DoubleSide });
    this.mesh = new Mesh(new PlaneGeometry(w / ppm, h / ppm), mat);
    this.mesh.position.set(box.x0 + w / ppm / 2, box.y1 - h / ppm / 2, z);
    this.mesh.renderOrder = 5;
  }
  dispose() { this.texture.dispose(); this.mesh.geometry.dispose(); (this.mesh.material as MeshBasicMaterial).dispose(); }
}

export class FlowPlane {
  readonly mesh: Group;
  private floor: Layer;
  private doors: Layer;
  private ppm: number;
  private box: Box;

  constructor(box: Box) {
    this.box = box;
    const W = box.x1 - box.x0, H = box.y1 - box.y0;
    this.ppm = Math.min(OVERLAY_PPM, MAX_PX / Math.max(W, H));
    const w = Math.ceil(W * this.ppm), h = Math.ceil(H * this.ppm);
    this.floor = new Layer(w, h, this.ppm, box, FLOOR_Z_M);
    this.doors = new Layer(w, h, this.ppm, box, DOOR_Z_M);
    this.mesh = new Group();
    this.mesh.add(this.floor.mesh, this.doors.mesh);
    this.mesh.visible = false;
  }

  /** screenPpm: screen px per metre now; the floor ribbons are RIBBON_WIDTH_K of the 2D width on screen. */
  paint(plan: Plan, levelIndex: number, ov: MovementOverlay, screenPpm = this.ppm) {
    const v = { scale: this.ppm, ox: this.box.x0, oy: this.box.y1 };
    const lvl = plan.levels[levelIndex];
    const k = RIBBON_WIDTH_K * (this.ppm / Math.max(1e-6, screenPpm));
    for (const [layer, fn] of [
      [this.floor, (ctx: CanvasRenderingContext2D) => {
        if (ov.show.heat) drawPresence(ctx, v, lvl.id, ov);
        // Floor ribbons: no door arrows here, no trails (2D only), no callouts (door numbers are 2D only, R2F9d).
        drawMovement(ctx, v, plan, levelIndex, { ...ov, show: { ...ov.show, trails: false, doors: false }, peopleMarks: false, doorLabels: 0, widthK: Math.min(6, Math.max(0.2, k)), fixedAlpha: RIBBON_ALPHA, minLineShare: RIBBON_MIN_SHARE, chevrons: false, recent: null });
      }],
      [this.doors, (ctx: CanvasRenderingContext2D) => {
        if (ov.show.doors) drawMovement(ctx, v, plan, levelIndex, { ...ov, show: { ...ov.show, trails: false, ribbons: false, lines: false, heat: false }, peopleMarks: false, doorLabels: 0, widthK: Math.min(6, Math.max(1, this.ppm / Math.max(1e-6, screenPpm))), doorsOnly: true, spot: undefined });
      }],
    ] as const) {
      const ctx = layer.canvas.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
      if (ov.on && lvl) fn(ctx);
      layer.texture.needsUpdate = true;
    }
    this.mesh.visible = ov.on;
  }

  dispose() { this.floor.dispose(); this.doors.dispose(); }
}
