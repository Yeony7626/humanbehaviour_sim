// Room labels that fit their room (owner 2026-11-06, "i want each room has room label"): every room shows its label —
// the name and number as in the drawing ("Café 101", "Studio Unit 203", "Stair S1") — scaled down to fit inside the room
// (not below MIN_LABEL_PX); if it still does not fit, the number alone ("203"); a room too small even for its number gets
// no text rather than a label spilling over its walls. Shared by the plan views (`layers/plan.ts`), the quiet plan and
// the residential context drawing.
import type { Pt } from '@behavior-sim/sim-core';
import { inPoly } from './anchor';
import { toScreen, type View } from './transform';

/** Smallest label size drawn [px]. */
export const MIN_LABEL_PX = 8;
export type LabelRect = [number, number, number, number];

/** The room number of a label: its last token when it carries a digit ("Studio Unit 203" → "203", "Stair S1" → "S1",
 *  "Private Office N4 (east wing north)" → "N4"); '' when the label has none. */
export function roomNumber(label: string | undefined): string {
  const t = (label ?? '').replace(/\([^)]*\)/g, '').trim().split(/\s+/).pop() ?? '';
  return /^[A-Z]{0,3}\d+[A-Z]?$/i.test(t) && /\d/.test(t) ? t : '';
}

export interface FitOpts {
  /** Font of a size: `(px) => '600 12px system-ui'`. */
  font: (px: number) => string;
  /** Nominal size [px]: the label is tried at it first, then smaller down to `min`. */
  size: number;
  min?: number;
  /** Boxes already taken (other labels, callouts); a candidate hitting one is skipped. */
  placed?: readonly LabelRect[];
}
export interface Fitted { text: string; px: number; rect: LabelRect }

const hit = (a: LabelRect, b: LabelRect) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** The first of `texts` (longest first, e.g. [full label, number]) that fits inside `polygon` around the screen point
 *  (x, y), at the nominal size or scaled down to `min` px; the font is left set to the fitted size. null = no text. */
export function fitRoomText(ctx: CanvasRenderingContext2D, v: View, polygon: readonly Pt[], x: number, y: number, texts: readonly string[], o: FitOpts): Fitted | null {
  const min = o.min ?? MIN_LABEL_PX;
  const xs = polygon.map((p) => toScreen(v, p[0], p[1]));
  const bw = Math.max(...xs.map((p) => p[0])) - Math.min(...xs.map((p) => p[0])), bh = Math.max(...xs.map((p) => p[1])) - Math.min(...xs.map((p) => p[1]));
  const inside = (sx: number, sy: number) => inPoly(polygon, sx / v.scale + v.ox, v.oy - sy / v.scale);
  for (const text of texts) {
    if (!text) continue;
    for (let px = o.size; px >= min - 1e-9; px = px > min && px - 1 < min ? min : px - 1) {
      ctx.font = o.font(px);
      const w = ctx.measureText(text).width + 4, h = px + 2;
      if (w > bw || h > bh) continue;
      const rect: LabelRect = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
      if (!(inside(rect[0], rect[1]) && inside(rect[2], rect[1]) && inside(rect[0], rect[3]) && inside(rect[2], rect[3]))) continue;
      if (o.placed?.some((p) => hit(p, rect))) continue;
      return { text, px, rect };
    }
  }
  return null;
}
