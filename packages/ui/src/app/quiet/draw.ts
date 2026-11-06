// Quiet plan drawing (owner 2026-11-03): the plan as every other view draws it (wall weights, door swings, core poché,
// each lift car and stair) with one soft layer between the room fills and the walls. Colours: the theme's `quiet` role.
import type { GazeLevel, Plan } from '@behavior-sim/sim-core';
import { floorPerM2 } from '../../gaze/derive';
import { CORE_TAGS, drawPlan, drawWalls, labelAnchor } from '../../layers/plan';
import { hex, PLAN, QUIET, WHITE, withAlpha } from '../../view/theme';
import { toScreen, type View } from '../../view/transform';

/** Tint of the four "where people stay" steps (the approved mockup's alphas). */
export const STAY_ALPHA = [0.1, 0.22, 0.36, 0.52] as const;
const FONT = '12px system-ui, -apple-system, "Segoe UI", sans-serif';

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

/** Half the widest gap between rooms drawn as solid wall [m]: room outlines are finish faces, so the wall is the gap
 *  between neighbouring rooms (owner 2026-11-05, "it is missing the walls"). Exterior walls are drawn this deep outside
 *  the outer rooms (A: the plan carries no wall solids); gaps wider than twice this stay open (shafts, voids). */
export const WALL_FILL_M = 0.3;

/** Solid wall mass under the rooms: every room outline stroked WALL_FILL_M deep, cut at doors; the white room fills drawn
 *  after it leave only the gaps between rooms and a band outside the outer walls. */
export function paintWallMass(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string) {
  const d = 2 * WALL_FILL_M * v.scale;
  ctx.save(); ctx.lineJoin = 'miter'; ctx.miterLimit = 2; ctx.strokeStyle = PLAN.poche; ctx.lineWidth = d;
  for (const r of plan.rooms) if (r.level === level) { polyPath(ctx, v, r.polygon); ctx.stroke(); }
  ctx.strokeStyle = QUIET.paper; ctx.lineCap = 'butt'; ctx.lineWidth = d + 2;
  for (const door of plan.doors) if (door.level === level) {
    const [a, b] = [toScreen(v, door.segment[0][0], door.segment[0][1]), toScreen(v, door.segment[1][0], door.segment[1][1])];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L * (d / 2 + 1), ny = (b[0] - a[0]) / L * (d / 2 + 1);
    ctx.beginPath(); ctx.moveTo(a[0] + nx, a[1] + ny); ctx.lineTo(a[0] - nx, a[1] - ny); ctx.lineTo(b[0] - nx, b[1] - ny); ctx.lineTo(b[0] + nx, b[1] + ny); ctx.closePath();
    ctx.fillStyle = QUIET.paper; ctx.fill();
  }
  ctx.restore();
}

/** Paper, wall mass, room fills, the one layer, walls. */
export function paintQuietPlan(ctx: CanvasRenderingContext2D, v: View, w: number, h: number, plan: Plan, level: string, p: QuietLayerPaint = {}) {
  ctx.fillStyle = QUIET.paper; ctx.fillRect(0, 0, w, h);
  paintWallMass(ctx, v, plan, level);
  drawPlan(ctx, v, plan, level, { labels: false, targets: false, conventions: true });
  // White rooms on paper (the mockup), so the faintest tint still reads; cores keep their poché.
  ctx.fillStyle = WHITE;
  for (const r of plan.rooms) if (r.level === level && !CORE_TAGS.has(r.tag)) { polyPath(ctx, v, r.polygon); ctx.fill(); }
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

/** Small grey room names, only where the name fits inside the room at this scale. */
export function paintNames(ctx: CanvasRenderingContext2D, v: View, plan: Plan, names: readonly { room: string; text: string }[]) {
  ctx.save(); ctx.font = FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = QUIET.ink2;
  for (const n of names) {
    const r = plan.rooms.find((x) => x.id === n.room);
    if (!r) continue;
    const xs = r.polygon.map((p) => p[0]), wide = (Math.max(...xs) - Math.min(...xs)) * v.scale;
    if (ctx.measureText(n.text).width > wide - 8) continue;
    const [x, y] = labelAnchor(r.polygon), [sx, sy] = toScreen(v, x, y);
    ctx.fillText(n.text, sx, sy);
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
