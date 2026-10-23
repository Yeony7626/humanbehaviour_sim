// Counting lines on the plan (spec §11.3 "On screen", §11 "Counting lines"; owner 2026-10-22, D1–D10, step 1): every
// drawn `count_lines[]` entry of the level as a labelled line with its flow in p/min (the run's busiest minute and the
// mean over the minutes anyone crossed) and per metre of line. Threshold lines are the door callouts of the Flow view.
import type { CountLineOutput, Plan } from '@behavior-sim/sim-core';
import { toScreen, type View } from '../view/transform';
import { DOOR_ARROW, HALO } from '../view/theme';

/** Count lines share the door-arrow role: both are measured crossings (view/theme.ts COLOUR_ROLES). */
export const COUNT_LINE_COLOUR: string = DOOR_ARROW[DOOR_ARROW.length - 1];
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Peak and mean p/min of a counted line (bins of 60 s; mean over the bins up to the last crossing). */
export function lineFlow(l: CountLineOutput['lines'][number]): { peak: number; mean: number; total: number } {
  const n = Math.max(l.plus.length, l.minus.length);
  let peak = 0, total = 0;
  for (let b = 0; b < n; b++) { const k = ((l.plus[b] ?? 0) + (l.minus[b] ?? 0)) * (60 / l.bin_s); peak = Math.max(peak, k); total += (l.plus[b] ?? 0) + (l.minus[b] ?? 0); }
  return { peak, mean: n ? total / ((n * l.bin_s) / 60) : 0, total };
}

/** "per metre of line" wording (§11.3: card and chart wording uses the kind's noun; "line" for a drawn line). */
export const LINE_RATE_UNIT = 'people/min per metre of line';

export function drawCountLines(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelId: string, out: CountLineOutput | null) {
  const lines = (plan.count_lines ?? []).filter((c) => c.level === levelId);
  if (!lines.length) return;
  ctx.save();
  for (const c of lines) {
    const [a, b] = [toScreen(v, c.segment[0][0], c.segment[0][1]), toScreen(v, c.segment[1][0], c.segment[1][1])];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    ctx.strokeStyle = COUNT_LINE_COLOUR; ctx.lineWidth = 2; ctx.setLineDash([8, 4]);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    ctx.setLineDash([]);
    for (const p of [a, b]) { ctx.beginPath(); ctx.moveTo(p[0] - nx * 6, p[1] - ny * 6); ctx.lineTo(p[0] + nx * 6, p[1] + ny * 6); ctx.stroke(); }
    // The + side (L of a → b, §11) carries a small arrow: + counts walkers crossing from it.
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    ctx.beginPath(); ctx.moveTo(m[0] - nx * 10, m[1] - ny * 10); ctx.lineTo(m[0] + nx * 4, m[1] + ny * 4); ctx.stroke();
    const r = out?.lines.find((x) => x.id === c.id);
    const len = Math.hypot(c.segment[1][0] - c.segment[0][0], c.segment[1][1] - c.segment[0][1]);
    const f = r ? lineFlow(r) : null;
    const text = `${c.name ?? c.id} · ${f ? `${f.total} crossings · busiest minute ${f.peak.toFixed(0)} p/min, ${(f.peak / len).toFixed(2)} ${LINE_RATE_UNIT}` : 'p/min after the run'}`;
    ctx.font = `600 11px ${FONT}`;
    const w = ctx.measureText(text).width;
    // Above the line's upper end, kept inside the canvas.
    const top = a[1] < b[1] ? a : b, cw = ctx.canvas.width / (ctx.getTransform().a || 1);
    const tx = Math.max(4, Math.min(cw - w - 8, top[0] - w / 2)), ty = top[1] - 10;
    ctx.globalAlpha = 0.9; ctx.fillStyle = HALO; ctx.fillRect(tx - 3, ty - 11, w + 6, 15); ctx.globalAlpha = 1;
    ctx.fillStyle = COUNT_LINE_COLOUR; ctx.fillText(text, tx, ty);
  }
  ctx.restore();
}
