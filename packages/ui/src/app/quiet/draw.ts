// Quiet plan drawing (owner 2026-11-03): the plan as every other view draws it (wall weights, door swings, core poché,
// each lift car and stair) with one soft layer between the room fills and the walls. Colours: the theme's `quiet` role.
import type { GazeLevel, Plan } from '@behavior-sim/sim-core';
import { floorPerM2 } from '../../gaze/derive';
import { CORE_TAGS, drawPlan, drawWalls, labelAnchor } from '../../layers/plan';
import { hex, QUIET, WHITE, withAlpha } from '../../view/theme';
import { toScreen, type View } from '../../view/transform';
import { openToBelow } from '../../view/contextRegistry';
import { fitRoomText, type LabelRect } from '../../view/labelFit';
import { polyArea } from '../../view/anchor';

/** Tint of the four "where people stay" steps (the approved mockup's alphas). */
export const STAY_ALPHA = [0.1, 0.22, 0.36, 0.52] as const;
const FONT_FAMILY = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const FONT = `12px ${FONT_FAMILY}`;

export interface QuietLayerPaint {
  /** Where people stay: step 1–4 per room. */
  stay?: Map<string, number>;
  /** Where people go: thresholds with their share of the busiest one's crossings (0–1). */
  doors?: { seg: readonly (readonly [number, number])[]; share: number }[];
  /** Where eyes go: the level's floor look field and the value drawn darkest. */
  gaze?: { level: GazeLevel; max: number };
}

export const polyPath = (ctx: CanvasRenderingContext2D, v: View, poly: readonly (readonly [number, number])[]) => {
  ctx.beginPath();
  poly.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  ctx.closePath();
};

/** Paper, room fills (over the wall mass drawPlan lays down), the one layer, walls. */
export function paintQuietPlan(ctx: CanvasRenderingContext2D, v: View, w: number, h: number, plan: Plan, level: string, p: QuietLayerPaint = {}) {
  ctx.fillStyle = QUIET.paper; ctx.fillRect(0, 0, w, h);
  drawPlan(ctx, v, plan, level, { labels: false, targets: false, conventions: true });
  // White rooms on paper (the mockup), so the faintest tint still reads; cores keep their poché.
  ctx.fillStyle = WHITE;
  const voids = openToBelow(plan); // open to below: no floor of its own (drawWalls draws the void symbol)
  for (const r of plan.rooms) if (r.level === level && !CORE_TAGS.has(r.tag) && !voids.has(r.id)) { polyPath(ctx, v, r.polygon); ctx.fill(); }
  if (p.stay) for (const r of plan.rooms) {
    const k = r.level === level ? p.stay.get(r.id) : undefined;
    if (!k) continue;
    polyPath(ctx, v, r.polygon); ctx.fillStyle = withAlpha(QUIET.ochre, STAY_ALPHA[k - 1]); ctx.fill();
  }
  if (p.gaze) {
    // One image pixel per cell, scaled up smoothly: overlapping translucent cell squares would draw a lattice.
    const f = p.gaze.level.G.floor, vals = floorPerM2(p.gaze.level), [cr, cg, cb] = hex(QUIET.eyes);
    const img = new ImageData(f.cols, f.rows);
    for (let r = 0; r < f.rows; r++) for (let k = 0; k < f.cols; k++) {
      const val = vals[r * f.cols + k];
      if (!(val > 0)) continue;
      const o = 4 * ((f.rows - 1 - r) * f.cols + k); // image rows run down, grid rows up
      img.data[o] = cr; img.data[o + 1] = cg; img.data[o + 2] = cb; img.data[o + 3] = 255 * 0.6 * Math.sqrt(Math.min(1, val / p.gaze.max));
    }
    const off = document.createElement('canvas');
    off.width = f.cols; off.height = f.rows; off.getContext('2d')!.putImageData(img, 0, 0);
    const [x, y] = toScreen(v, f.x0, f.y0 + f.rows * f.cell_m);
    ctx.save(); ctx.imageSmoothingEnabled = true; ctx.drawImage(off, x, y, f.cols * f.cell_m * v.scale, f.rows * f.cell_m * v.scale); ctx.restore();
  }
  drawWalls(ctx, v, plan, level, { labels: false, targets: false, conventions: true });
  if (p.doors) {
    ctx.save(); ctx.strokeStyle = withAlpha(QUIET.ochre, 0.8); ctx.lineCap = 'round';
    for (const d of p.doors) {
      const [a, b] = [toScreen(v, d.seg[0][0], d.seg[0][1]), toScreen(v, d.seg[1][0], d.seg[1][1])];
      ctx.lineWidth = 1.5 + 9 * d.share; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    ctx.restore();
  }
}

/** Small grey room names (owner 2026-11-06, every room labelled): the first text of each room ([label, number]) that fits
 *  inside it, scaled down to 8 px; no text where even the number does not fit. Voids keep their "Open to below". */
export function paintNames(ctx: CanvasRenderingContext2D, v: View, plan: Plan, names: readonly { room: string; texts: readonly string[] }[]) {
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = QUIET.ink2;
  const voids = openToBelow(plan), placed: LabelRect[] = [];
  // Larger rooms first, so a small room's name never takes the place of a big one's.
  const rooms = names.map((n) => ({ n, r: plan.rooms.find((x) => x.id === n.room) })).filter((x) => x.r && !voids.has(x.r.id))
    .sort((a, b) => Math.abs(polyArea(b.r!.polygon)) - Math.abs(polyArea(a.r!.polygon)));
  for (const { n, r } of rooms) {
    const [x, y] = labelAnchor(r!.polygon), [sx, sy] = toScreen(v, x, y);
    const f = fitRoomText(ctx, v, r!.polygon, sx, sy, n.texts, { font: (px) => `${px}px ${FONT_FAMILY}`, size: 12, placed });
    if (!f) continue;
    placed.push(f.rect);
    ctx.fillText(f.text, sx, sy);
  }
  ctx.restore();
}

/** A room outline (selected = ink, hovered = grey). */
export function paintOutline(ctx: CanvasRenderingContext2D, v: View, plan: Plan, room: string, strong: boolean) {
  const r = plan.rooms.find((x) => x.id === room);
  if (!r) return;
  ctx.save(); polyPath(ctx, v, r.polygon); ctx.strokeStyle = strong ? QUIET.ink : QUIET.ink2; ctx.lineWidth = strong ? 2 : 1; ctx.stroke(); ctx.restore();
}

/** The value a gaze floor field is drawn darkest at: its 98th percentile, so one hot cell does not wash out the rest. */
export function gazeTop(l: GazeLevel): number {
  const v = [...floorPerM2(l)].filter((x) => x > 0).sort((a, b) => a - b);
  return v.length ? v[Math.min(v.length - 1, Math.floor(0.98 * v.length))] : 1;
}
