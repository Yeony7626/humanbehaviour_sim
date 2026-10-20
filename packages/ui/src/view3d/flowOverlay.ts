// Animated flow layers in 3D (P6 legibility fix): per level a transparent plane 3 cm above the floor drape, painted by
// the same 2D painter (layers/movement.ts) at true scale, repainted on every animation tick. Lighter than repainting
// the drape: the drape keeps the plan, this canvas only carries flows, trails, ribbons and heat.
import { CanvasTexture, DoubleSide, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import type { Plan } from '@behavior-sim/sim-core';
import { LINE_MIN_PX, drawMovement, drawPresence, type MovementOverlay } from '../layers/movement';
import type { Box } from '../view/transform';

/** A: plan px per metre of the overlay (≤ 2048 px side): lines and labels as in a 2D view at this zoom. */
export const OVERLAY_PPM = 16;
const MAX_PX = 2048;

export class FlowPlane {
  readonly mesh: Mesh;
  private canvas: HTMLCanvasElement;
  private texture: CanvasTexture;
  private ppm: number;
  private box: Box;

  constructor(box: Box) {
    this.box = box;
    const W = box.x1 - box.x0, H = box.y1 - box.y0;
    this.ppm = Math.min(OVERLAY_PPM, MAX_PX / Math.max(W, H));
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.ceil(W * this.ppm); this.canvas.height = Math.ceil(H * this.ppm);
    this.texture = new CanvasTexture(this.canvas); this.texture.colorSpace = SRGBColorSpace;
    // depthTest off: the flows are never hidden by a (cut) wall or a desk (R2F9c).
    const mat = new MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false, depthTest: false, side: DoubleSide });
    this.mesh = new Mesh(new PlaneGeometry(this.canvas.width / this.ppm, this.canvas.height / this.ppm), mat);
    this.mesh.position.set(box.x0 + this.canvas.width / this.ppm / 2, box.y1 - this.canvas.height / this.ppm / 2, 0.03);
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }

  /** screenPpm: screen px per metre now; line widths grow so the thinnest line stays at least 2 screen px (R2F9c). */
  paint(plan: Plan, levelIndex: number, ov: MovementOverlay, screenPpm = this.ppm) {
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const v = { scale: this.ppm, ox: this.box.x0, oy: this.box.y1 };
    const lvl = plan.levels[levelIndex];
    if (ov.on && lvl) {
      if (ov.show.heat) drawPresence(ctx, v, lvl.id, ov);
      const k = Math.max(1, (2 / LINE_MIN_PX) * (this.ppm / Math.max(1e-6, screenPpm)));
      drawMovement(ctx, v, plan, levelIndex, { ...ov, show: { ...ov.show, trails: false }, peopleMarks: false, doorLabels: 0, widthK: Math.min(6, k) }); // door numbers: 2D only (R2F9d)
    }
    this.mesh.visible = ov.on;
    this.texture.needsUpdate = true;
  }

  dispose() { this.texture.dispose(); this.mesh.geometry.dispose(); (this.mesh.material as MeshBasicMaterial).dispose(); }
}
