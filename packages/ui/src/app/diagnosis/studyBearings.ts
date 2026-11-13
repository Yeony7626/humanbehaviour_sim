import type { Plan, Pt } from '@behavior-sim/sim-core';
import { contextOutlines } from '../../view/contextRegistry';
import { fitView, levelBox, toScreen, type Box, type View } from '../../view/transform';
import { COLOUR_ROLES } from '../../view/theme';

export const SOURCE_ORIENTATION = 'Source orientation; geographic north not supplied.';
const ink = COLOUR_ROLES.neutral.ink2;
const selection = '#b84424';

/** All sizes here are CSS pixels, independent of the canvas backing-store density. */
export function studyDrawingHeight(width: number, height: number, focused: boolean, locator = false): number {
  // The existing 112 px locator is itself a supporting thumbnail, not another main drawing.
  if (locator) return height;
  const band = focused ? (width >= 300 ? 112 : 188) : (width >= 240 ? 76 : 100);
  return Math.max(1, height - band);
}

/** A and B always fit the same union, including when a proposed room moves or grows. */
export function studyBounds(base: Plan, proposed: Plan, levels: readonly string[], roomIds: readonly string[], focused: boolean): Box {
  const pts = focused ? [base, proposed].flatMap(plan => plan.rooms.filter(r => roomIds.includes(r.id) && levels.includes(r.level)).flatMap(r => r.polygon)) : [];
  if (pts.length) return { x0: Math.min(...pts.map(p => p[0])) - 6, x1: Math.max(...pts.map(p => p[0])) + 6, y0: Math.min(...pts.map(p => p[1])) - 6, y1: Math.max(...pts.map(p => p[1])) + 6 };
  const a = levelBox(base, levels), b = levelBox(proposed, levels);
  return { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) };
}

/** Largest 1/2/5 metric interval fitting the available bar width. No rounded pixel length. */
export function studyScaleBar(scale: number, maxPixels = 90): { metres: number; pixels: number; label: string } | null {
  if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(maxPixels) || maxPixels <= 0) return null;
  const maxMetres = maxPixels / scale;
  if (!Number.isFinite(maxMetres) || maxMetres <= 0) return null;
  const power = 10 ** Math.floor(Math.log10(maxMetres));
  const metres = [5, 2, 1].map(n => n * power).find(n => n > 0 && n <= maxMetres);
  if (metres === undefined) return null;
  return { metres, pixels: metres * scale, label: `${Number(metres.toPrecision(3))} m` };
}

function polygon(ctx: CanvasRenderingContext2D, points: readonly Pt[], view: View) {
  ctx.beginPath();
  points.forEach((pt, i) => { const p = toScreen(view, ...pt); if (i) ctx.lineTo(...p); else ctx.moveTo(...p); });
  ctx.closePath();
}

function wrappedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number) {
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { ctx.fillText(line, x, y); y += 16; line = word; }
    else line = next;
  }
  if (line) ctx.fillText(line, x, y);
}

/** Bearings live in their own band, never over the plan, its people, or measured evidence. */
export function drawStudyBearings(ctx: CanvasRenderingContext2D, p: {
  width: number; height: number; view: View; base: Plan; proposed: Plan; plan: Plan;
  levels: readonly string[]; roomIds: readonly string[]; focused: boolean;
}) {
  if (!Number.isFinite(p.width) || p.width <= 24 || !Number.isFinite(p.height) || p.height <= 0) return null;
  const bar = studyScaleBar(p.view.scale, Math.min(90, p.width - 24));
  if (!bar) return null;
  const top = studyDrawingHeight(p.width, p.height, p.focused);
  const narrow = p.width < 300;
  ctx.save();
  ctx.fillStyle = COLOUR_ROLES.neutral.white; ctx.fillRect(0, top, p.width, p.height - top);
  ctx.strokeStyle = COLOUR_ROLES.neutral.grid; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(12, top + .5); ctx.lineTo(p.width - 12, top + .5); ctx.stroke();
  ctx.font = '12px "DM Sans", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  const barY = top + (p.focused && narrow ? 110 : 16);
  ctx.fillStyle = ink; ctx.strokeStyle = ink; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(12, barY); ctx.lineTo(12, barY + 6); ctx.lineTo(12 + bar.pixels, barY + 6); ctx.lineTo(12 + bar.pixels, barY); ctx.stroke();
  ctx.fillText('0', 12, barY + 10); ctx.textAlign = 'right'; ctx.fillText(bar.label, 12 + bar.pixels, barY + 10); ctx.textAlign = 'left';
  const textWidth = p.focused && !narrow ? p.width - 154 : p.width - 24;
  wrappedText(ctx, SOURCE_ORIENTATION, 12, barY + 30, textWidth);
  if (p.focused) {
    const x = narrow ? 12 : p.width - 130, y = top + 8, w = 118, h = 72;
    ctx.fillStyle = ink; ctx.fillText('Whole-floor locator', x, y);
    // This is the real complete floor at its own scale, with the same A/B union and orientation.
    const fitted = fitView(studyBounds(p.base, p.proposed, p.levels, [], false), w, h, 1.5);
    const locatorView = { ...fitted, ox: fitted.ox - x / fitted.scale, oy: fitted.oy + (y + 18) / fitted.scale };
    ctx.save(); ctx.beginPath(); ctx.rect(x, y + 18, w, h); ctx.clip();
    ctx.strokeStyle = COLOUR_ROLES.neutral.label; ctx.lineWidth = .6;
    for (const points of contextOutlines(p.plan, p.levels)) { polygon(ctx, points, locatorView); ctx.stroke(); }
    const rooms = p.plan.rooms.filter(r => p.levels.includes(r.level));
    for (const room of rooms) { polygon(ctx, room.polygon, locatorView); ctx.stroke(); }
    for (const room of rooms.filter(r => p.roomIds.includes(r.id))) {
      polygon(ctx, room.polygon, locatorView); ctx.fillStyle = selection; ctx.globalAlpha = .24; ctx.fill();
      ctx.globalAlpha = 1; ctx.strokeStyle = selection; ctx.lineWidth = 2; ctx.stroke();
    }
    ctx.restore(); ctx.fillStyle = selection; ctx.fillText('Selected area outlined', x, y + 89);
  }
  ctx.restore();
  return bar;
}
