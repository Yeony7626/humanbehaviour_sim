// Design-question overlays (P6 rework): evidence drawn on the plan at true scale, whole-run numbers over N seeds.
// (1) core: anchors coloured by walk time to the nearest core stop, assignment lines, stop labels with use and wait;
// (2) circulation: pinch points sized by time lost queueing, with the number; (3) amenity: anchors coloured by walk time
// to the selected amenity tag, rooms outlined with peak ÷ capacity; (4) collaboration: encounters counted per 1 m cell
// as true-scale squares with the count. Plus finding pins, a scale bar and the plan-frame axis.
import type { Plan, Pt } from '@behavior-sim/sim-core';
import type { DesignModel } from '../app/design/model';
import { ENC_CELL_M, seatedTag } from '../app/design/model';
import type { Finding } from '../app/design/findings';
import { fmtStat } from '../app/design/stats';
import { WALK_BINS_S } from '../app/design/thresholds';
import { INK, RAMP, SERIES, rgb, rampAt } from '../view/theme';
import { toScreen, type View } from '../view/transform';
import { fmt } from '../charts/core';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Fixed walk-time bins (thresholds.ts WALK_BINS_S) → colours, light → dark; shared by every plan option. */
export const WALK_COLOURS = [RAMP.blue[0], RAMP.blue[1], RAMP.blue[2], RAMP.blue[3], RAMP.blue[5], RAMP.blue[6]];
export function walkColour(s: number): string {
  let i = 0;
  while (i < WALK_BINS_S.length && s >= WALK_BINS_S[i]) i++;
  return WALK_COLOURS[i];
}
export const walkBinLabels = () => WALK_COLOURS.map((_, i) => (i === 0 ? `< ${WALK_BINS_S[0]}` : i === WALK_BINS_S.length ? `≥ ${WALK_BINS_S[i - 1]}` : `${WALK_BINS_S[i - 1]}–${WALK_BINS_S[i]}`));

/** Label boxes placed so far in this paint (reset by `resetLabels`); a new box moves down until it overlaps none. */
let placed: [number, number, number, number][] = [];
export const resetLabels = () => { placed = []; };

function label(ctx: CanvasRenderingContext2D, x: number, y0: number, lines: string[], bold = 0) {
  ctx.font = `11px ${FONT}`;
  const w = Math.max(...lines.map((l, i) => { ctx.font = `${i < bold ? 600 : 400} 11px ${FONT}`; return ctx.measureText(l).width; })) + 8;
  const h = 14 * lines.length + 4;
  let y = y0;
  for (let k = 0; k < 40 && placed.some(([a, b, c, d]) => x < c && x + w > a && y < d && y + h > b); k++) y += 8;
  placed.push([x, y, x + w, y + h]);
  ctx.fillStyle = 'rgba(252,252,251,0.93)'; ctx.strokeStyle = INK.axis; ctx.lineWidth = 1;
  ctx.fillRect(x, y, w, 14 * lines.length + 4); ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 14 * lines.length + 3);
  lines.forEach((l, i) => { ctx.font = `${i < bold ? 600 : 400} 11px ${FONT}`; ctx.fillStyle = i < bold ? INK.primary : INK.secondary; ctx.fillText(l, x + 4, y + 13 + 14 * i); });
}

function marker(ctx: CanvasRenderingContext2D, v: View, p: Pt, fill: string, text?: string) {
  const [x, y] = toScreen(v, p[0], p[1]), r = Math.max(4, 0.3 * v.scale);
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fillStyle = fill; ctx.fill();
  ctx.lineWidth = 1.25; ctx.strokeStyle = INK.primary; ctx.stroke();
  if (text && v.scale >= 14) { ctx.font = `600 10px ${FONT}`; ctx.fillStyle = INK.primary; ctx.fillText(text, x + r + 2, y + 3); }
}

const stopPoint = (plan: Plan, link: string, level: string): Pt | undefined => plan.vertical_links.find((v) => v.id === link)?.stops.find((s) => s.level === level)?.point;

export function drawCore(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string) {
  const rows = m.static.core.rows.filter((r) => r.level === level);
  ctx.setLineDash([3, 4]); ctx.lineWidth = 1; ctx.strokeStyle = INK.muted;
  for (const r of rows) {
    const sp = r.core && stopPoint(m.plan, r.core.ref, level);
    if (!sp) continue;
    const [ax, ay] = toScreen(v, r.point[0], r.point[1]), [bx, by] = toScreen(v, sp[0], sp[1]);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const r of rows) marker(ctx, v, r.point, r.core ? walkColour(r.core.s) : '#ffffff', r.core ? `${fmt(r.core.s, 0)} s` : 'no core');
  // Stop labels: who uses it (assigned anchors) and, for lifts, the measured wait.
  for (const link of m.plan.vertical_links) {
    const sp = stopPoint(m.plan, link.id, level);
    if (!sp) continue;
    const n = rows.filter((r) => r.core?.ref === link.id).length;
    const lines = [`${link.type} ${link.id}`, n ? `nearest core for ${n} of ${rows.length} desks` : rows.length ? 'nearest for no desk' : ''].filter(Boolean);
    if (link.type === 'elevator') {
      const el = m.elements.find((e) => e.id === `${link.id}:${level}`);
      if (el && el.waits.mean > 0) lines.push(`wait ${fmt(el.delay.mean / el.waits.mean, 1)} s per boarding · ${fmt(el.waits.mean, 1)} boardings per run`);
    }
    const [x, y] = toScreen(v, sp[0], sp[1]);
    label(ctx, x + 10, y - 40, lines, 1);
  }
}

export function drawCirculation(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, per: string, clock: (t: number) => string) {
  const els = m.elements.filter((e) => e.delay.mean > 0 && e.at.some((a) => a.level === level));
  els.forEach((e, k) => {
    const p = e.at.find((a) => a.level === level)!.point, [x, y] = toScreen(v, p[0], p[1]);
    const r = 5 + 2.2 * Math.sqrt(e.delay.mean);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.globalAlpha = 0.35; ctx.fillStyle = rgb(rampAt(RAMP.orange, Math.min(1, e.max_queue.mean / 5))); ctx.fill(); ctx.globalAlpha = 1;
    ctx.lineWidth = 2; ctx.strokeStyle = RAMP.orange[5]; ctx.stroke();
    if (k < 6) label(ctx, x + r + 4, y - 22, [e.label, `${fmtStat(e.delay, 'p·s')} lost ${per}`, `longest queue ${e.worst_queue}${Number.isFinite(e.worst_queue_t) ? ` at ${clock(e.worst_queue_t)}` : ''}`], 1);
  });
}

export function drawAmenity(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, tag: string) {
  const a = m.static.amenity.find((x) => x.tag === tag);
  if (!a) return;
  for (const room of m.plan.rooms.filter((r) => r.tag === tag && r.level === level)) {
    ctx.beginPath();
    room.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath(); ctx.lineWidth = 3; ctx.strokeStyle = SERIES[2]; ctx.stroke();
    const c = m.crowd.find((x) => x.room === room.id);
    const cx = room.polygon.reduce((s, p) => s + p[0], 0) / room.polygon.length, cy = Math.max(...room.polygon.map((p) => p[1]));
    const [x, y] = toScreen(v, cx, cy);
    const over = c && seatedTag(c.tag) && c.capacity > 0 && c.peak.mean > c.capacity;
    if (c) label(ctx, x - 50, y + 4, [`${room.label ?? room.id}`, `peak ${fmtStat(c.peak, '', 1)} / capacity ${c.capacity}${c.capacity > 0 ? ` (${fmt((100 * c.peak.mean) / c.capacity, 0)} %)` : ''}${over ? ' ⚠ over' : ''}`], 1);
  }
  ctx.setLineDash([2, 4]); ctx.lineWidth = 1; ctx.strokeStyle = SERIES[2];
  for (const r of a.rows.filter((x) => x.level === level && x.trip && x.trip.levels === 0)) {
    const room = m.plan.rooms.find((x) => x.id === r.trip!.ref)!;
    const c = room.polygon.reduce((s, p) => [s[0] + p[0] / room.polygon.length, s[1] + p[1] / room.polygon.length], [0, 0]);
    const [ax, ay] = toScreen(v, r.point[0], r.point[1]), [bx, by] = toScreen(v, c[0], c[1]);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const r of a.rows.filter((x) => x.level === level)) marker(ctx, v, r.point, r.trip ? walkColour(r.trip.s) : '#ffffff', r.trip ? `${fmt(r.trip.s, 0)} s${r.trip.levels ? ' ↕' : ''}` : 'none');
}

/** Encounter squares; `max` is the shared colour-scale top (pass the A ∪ B max when comparing). Returns the max used. */
export function drawEncounters(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, kinds: 'pc' | 'co', max?: number): number {
  const val = (c: DesignModel['enc'][number]) => (kinds === 'pc' ? c.planned + c.chance : c.copresence);
  const cells = m.enc.filter((c) => c.level === level && val(c) > 0);
  const top = max ?? Math.max(0, ...m.enc.map(val));
  if (!(top > 0)) return 0;
  const ramp = kinds === 'pc' ? RAMP.orange : RAMP.blue;
  for (const c of cells) {
    const [x, y] = toScreen(v, c.x0, c.y0 + ENC_CELL_M), s = ENC_CELL_M * v.scale;
    ctx.fillStyle = rgb(rampAt(ramp, 0.15 + 0.85 * Math.sqrt(val(c) / top))); ctx.fillRect(x, y, s, s);
    ctx.strokeStyle = 'rgba(11,11,11,0.25)'; ctx.lineWidth = 0.5; ctx.strokeRect(x, y, s, s);
    if (v.scale >= 22) { ctx.font = `600 10px ${FONT}`; ctx.fillStyle = val(c) / top > 0.5 ? '#fff' : INK.primary; ctx.textAlign = 'center'; ctx.fillText(fmt(val(c), 1), x + s / 2, y + s / 2 + 3); ctx.textAlign = 'left'; }
  }
  return top;
}

/** Numbered finding pins (rank in the findings list); the selected one is ringed. */
export function drawPins(ctx: CanvasRenderingContext2D, v: View, fs: readonly Finding[], level: string, selected: string | null) {
  fs.forEach((f, i) => {
    if (!f.pin || f.pin.level !== level) return;
    const [x, y] = toScreen(v, f.pin.point[0], f.pin.point[1]);
    const on = f.id === selected;
    ctx.beginPath(); ctx.arc(x, y - 16, on ? 11 : 9, 0, 2 * Math.PI);
    ctx.fillStyle = on ? SERIES[7] : INK.primary; ctx.fill();
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 7); ctx.lineWidth = 2; ctx.strokeStyle = on ? SERIES[7] : INK.primary; ctx.stroke();
    ctx.font = `700 11px ${FONT}`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(String(i + 1), x, y - 12); ctx.textAlign = 'left';
    if (on) { ctx.beginPath(); ctx.arc(x, y, 18, 0, 2 * Math.PI); ctx.lineWidth = 2; ctx.strokeStyle = SERIES[7]; ctx.stroke(); }
  });
}

/** Scale bar (a round length of about 1/5 of the canvas width) and the plan-frame +y arrow, bottom-left. */
export function drawScaleBar(ctx: CanvasRenderingContext2D, v: View, width: number, height: number) {
  const target = width / 5 / v.scale, steps = [1, 2, 5, 10, 20, 50, 100];
  const L = steps.reduce((b, s) => (s <= target ? s : b), 1), px = L * v.scale, x = 14, y = height - 14;
  ctx.fillStyle = 'rgba(252,252,251,0.9)'; ctx.fillRect(x - 6, y - 30, px + 70, 38);
  ctx.strokeStyle = INK.primary; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x, y); ctx.lineTo(x + px, y); ctx.lineTo(x + px, y - 5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + px / 2, y); ctx.lineTo(x + px / 2, y - 3); ctx.lineWidth = 1; ctx.stroke();
  ctx.font = `600 11px ${FONT}`; ctx.fillStyle = INK.primary; ctx.fillText(`${L} m`, x + px + 6, y + 1);
  // +y arrow (plan frame, spec §1.1; north is not part of contract 1).
  const ax = x + px + 48;
  ctx.beginPath(); ctx.moveTo(ax, y); ctx.lineTo(ax, y - 22); ctx.lineWidth = 1.5; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(ax - 4, y - 16); ctx.lineTo(ax, y - 23); ctx.lineTo(ax + 4, y - 16); ctx.stroke();
  ctx.font = `10px ${FONT}`; ctx.fillText('+y', ax + 5, y - 14);
  ctx.fillStyle = INK.muted; ctx.fillText(`1 : ${fmt(1 / v.scale * 96 / 0.0254, 0)} at 96 dpi`, x, y - 18);
}
