// Design-question overlays (P6 rework): evidence drawn on the plan at true scale, whole-run numbers over N seeds.
// (1) core: anchors coloured by walk time to the nearest core stop, assignment lines, stop labels with use and wait;
// (2) circulation: pinch points sized by time lost queueing, with the number; (3) amenity: anchors coloured by walk time
// to the selected amenity tag, rooms outlined with peak ÷ capacity; (4) collaboration: encounters counted per 1 m cell
// as true-scale squares with the count. Plus finding pins, a scale bar and the plan-frame axis.
import type { Plan, Pt } from '@behavior-sim/sim-core';
import type { DesignModel } from '../app/design/model';
import { ENC_CELL_M, seatedTag } from '../app/design/model';
import { bankName, linkGroups, shortId, type Finding } from '../app/design/findings';
import { fmtStat } from '../app/design/stats';
import { INK, RAMP, SERIES, rgb, rampAt } from '../view/theme';
import { toScreen, type View } from '../view/transform';
import { fmt } from '../charts/core';
import { displayName } from '../app/names';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/**
 * Walk-time colour scale for desk dots (P6 review round 1, A6 / V6): bins from the data shown — quintile edges of the
 * walk times, rounded to whole seconds (one scale for A ∪ B in a comparison) — so neighbouring bins split the desks;
 * one violet ramp light → dark (violet is never used by the B − A diverging scale).
 */
export interface WalkScale { edges: number[]; colours: string[]; labels: string[] }
const WALK_RAMP = RAMP.violet.slice(1);
export function walkScale(values: readonly number[]): WalkScale {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  let edges: number[] = [];
  if (v.length) for (const q of [0.2, 0.4, 0.6, 0.8]) { const e = Math.round(v[Math.min(v.length - 1, Math.floor(q * v.length))]); if (e > (edges[edges.length - 1] ?? -Infinity) && e > Math.round(v[0])) edges.push(e); }
  if (!edges.length) edges = [Math.max(1, Math.round(v[0] ?? 15))];
  const n = edges.length + 1;
  const colours = Array.from({ length: n }, (_, i) => WALK_RAMP[Math.round((i * (WALK_RAMP.length - 1)) / Math.max(1, n - 1))]);
  const labels = colours.map((_, i) => (i === 0 ? `< ${edges[0]}` : i === edges.length ? `≥ ${edges[i - 1]}` : `${edges[i - 1]}–${edges[i]}`));
  return { edges, colours, labels };
}
export function walkColour(sc: WalkScale, s: number): string {
  let i = 0;
  while (i < sc.edges.length && s >= sc.edges[i]) i++;
  return sc.colours[i];
}
/** Walk times the Q1 / Q3 views colour on a level: to the nearest core (q 1) or to the nearest room of an amenity tag. */
export function walkValues(m: DesignModel, q: 1 | 3, tag = ''): number[] {
  if (q === 1) return m.static.core.rows.flatMap((r) => (r.core ? [r.core.s] : []));
  return m.static.amenity.find((a) => a.tag === tag)?.rows.flatMap((r) => (r.trip ? [r.trip.s] : [])) ?? [];
}

/** Label boxes placed so far in this paint (reset by `resetLabels`); a new box moves down until it overlaps none. */
let placed: [number, number, number, number][] = [];
/** Every box this paint drew (callouts and margin column): room labels drawn later keep clear of them (R2F10a). */
export const designRects: [number, number, number, number][] = [];
export const resetLabels = () => { placed = []; designRects.length = 0; };

function label(ctx: CanvasRenderingContext2D, x: number, y0: number, lines: string[], bold = 0) {
  ctx.font = `11px ${FONT}`;
  const w = Math.max(...lines.map((l, i) => { ctx.font = `${i < bold ? 600 : 400} 11px ${FONT}`; return ctx.measureText(l).width; })) + 8;
  const h = 14 * lines.length + 4;
  let y = y0;
  for (let k = 0; k < 40 && placed.some(([a, b, c, d]) => x < c && x + w > a && y < d && y + h > b); k++) y += 8;
  placed.push([x, y, x + w, y + h]); designRects.push([x, y, x + w, y + h]);
  ctx.fillStyle = 'rgba(252,252,251,0.93)'; ctx.strokeStyle = INK.axis; ctx.lineWidth = 1;
  ctx.fillRect(x, y, w, 14 * lines.length + 4); ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 14 * lines.length + 3);
  lines.forEach((l, i) => { ctx.font = `${i < bold ? 600 : 400} 11px ${FONT}`; ctx.fillStyle = i < bold ? INK.primary : INK.secondary; ctx.fillText(l, x + 4, y + 13 + 14 * i); });
}

/** Desk dot: fill = walk-time bin; no per-desk text below 30 px/m (the margin callouts carry the numbers). */
function marker(ctx: CanvasRenderingContext2D, v: View, p: Pt, fill: string, text?: string) {
  const [x, y] = toScreen(v, p[0], p[1]), r = Math.max(3.5, 0.28 * v.scale);
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fillStyle = fill; ctx.fill();
  ctx.lineWidth = 1; ctx.strokeStyle = INK.primary; ctx.stroke();
  if (text && v.scale >= 30) { ctx.font = `600 10px ${FONT}`; ctx.fillStyle = INK.primary; ctx.fillText(text, x + r + 2, y + 3); }
}

/** Catchment tint under a desk: a true-scale 1.4 m square in the colour of its nearest core / amenity room. */
function tint(ctx: CanvasRenderingContext2D, v: View, p: Pt, colour: string) {
  const [x, y] = toScreen(v, p[0], p[1]), h = 0.7 * v.scale;
  ctx.globalAlpha = 0.32; ctx.fillStyle = colour; ctx.fillRect(x - h, y - h, 2 * h, 2 * h); ctx.globalAlpha = 1;
}

const stopPoint = (plan: Plan, link: string, level: string): Pt | undefined => plan.vertical_links.find((v) => v.id === link)?.stops.find((s) => s.level === level)?.point;

/** Catchment colours (categorical; violet stays the walk-time ramp, red the selected pin). */
export const CATCH = [SERIES[0], SERIES[1], SERIES[2], SERIES[3], SERIES[4], SERIES[5], '#52514e'];

/** One core group on a level: a lift bank (cars within GROUP_M) or one stair. */
export interface CoreGroup { key: string; name: string; links: string[]; kind: 'lift' | 'stair'; point: Pt; colour: string }
export function coreGroups(plan: Plan, level: string): CoreGroup[] {
  const stops = plan.vertical_links.flatMap((l) => { const p = stopPoint(plan, l.id, level); return p ? [{ l, p }] : []; });
  const lifts = stops.filter((s) => s.l.type === 'elevator');
  const out: { kind: 'lift' | 'stair'; m: typeof stops }[] = [
    ...linkGroups(lifts, (s) => s.p).map((m) => ({ kind: 'lift' as const, m })),
    ...stops.filter((s) => s.l.type !== 'elevator').map((s) => ({ kind: 'stair' as const, m: [s] })),
  ];
  return out.map((g, i) => {
    const ids = g.m.map((s) => s.l.id), n = bankName(ids);
    const name = g.kind === 'lift' ? (g.m.length > 1 ? `Lift bank${n ? ` ${n}` : ''}` : `Lift ${ids[0]}`) : `Stair ${ids[0]}`;
    return { key: ids.join('+'), name, links: ids, kind: g.kind, point: [g.m.reduce((s, x) => s + x.p[0], 0) / g.m.length, g.m.reduce((s, x) => s + x.p[1], 0) / g.m.length] as Pt, colour: CATCH[i % CATCH.length] };
  });
}

/** Screen box of a level's plate. */
function plateBox(v: View, plan: Plan, level: string) {
  const ps = plan.rooms.filter((r) => r.level === level).flatMap((r) => r.polygon.map((p) => toScreen(v, p[0], p[1])));
  return { x0: Math.min(...ps.map((p) => p[0])), y0: Math.min(...ps.map((p) => p[1])), x1: Math.max(...ps.map((p) => p[0])), y1: Math.max(...ps.map((p) => p[1])) };
}

/**
 * Margin callouts: one box per item in a column outside the plate (right, else left, else over the plate's right edge),
 * stacked in the order of their anchors' screen y, with a thin leader from the box to the anchor. A coloured key square
 * ties a box to its catchment colour.
 */
function marginCallouts(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string, items: { at: Pt; colour: string; lines: string[] }[]) {
  if (!items.length) return;
  const W = ctx.canvas.width / (ctx.getTransform().a || 1), H = ctx.canvas.height / (ctx.getTransform().d || 1);
  const box = plateBox(v, plan, level);
  ctx.font = `600 11px ${FONT}`;
  const need = Math.max(...items.flatMap((it) => it.lines.map((l, i) => { ctx.font = `${i ? 400 : 600} 11px ${FONT}`; return ctx.measureText(l).width; }))) + 22;
  // The wider margin, if at least 120 px; text is condensed to fit (fillText max width) rather than covering the plate.
  const gapR = W - box.x1 - 16, gapL = box.x0 - 16, gap = Math.max(gapR, gapL);
  const right = gap >= 120 && gapR >= gapL, left = gap >= 120 && !right;
  const w = right || left ? Math.min(need, gap, 240) : Math.min(need, 240);
  const x = right ? box.x1 + 12 : left ? box.x0 - 12 - w : Math.min(W - w - 6, box.x1 - w);
  const sorted = items.map((it) => ({ ...it, s: toScreen(v, it.at[0], it.at[1]) })).sort((a, b) => a.s[1] - b.s[1]);
  const hs = sorted.map((it) => 14 * it.lines.length + 6), total = hs.reduce((a, b) => a + b + 6, -6);
  let y = Math.max(6, Math.min(H - total - 50, (box.y0 + box.y1) / 2 - total / 2));
  sorted.forEach((it, k) => {
    const h = hs[k], ex = right || !left ? x : x + w, ey = y + h / 2;
    ctx.strokeStyle = it.colour; ctx.lineWidth = 1; ctx.globalAlpha = 0.8;
    ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(it.s[0], it.s[1]); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(it.s[0], it.s[1], 2.5, 0, 2 * Math.PI); ctx.fillStyle = it.colour; ctx.fill();
    designRects.push([x, y, x + w, y + h]);
    ctx.fillStyle = 'rgba(252,252,251,0.96)'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = INK.axis; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.fillStyle = it.colour; ctx.fillRect(x + 5, y + 6, 9, 9);
    it.lines.forEach((l, i) => { ctx.font = `${i ? 400 : 600} 11px ${FONT}`; ctx.fillStyle = i ? INK.secondary : INK.primary; ctx.fillText(l, x + 18, y + 14 + 14 * i, w - 22); });
    y += h + 6;
  });
}

/** Q1 (P6 review round 1, A6 / V6): each desk tinted by the core group nearest to it (catchment) and dotted by its
 *  walk time (data-driven bins); per-group numbers in a margin column with leaders; no per-desk rays. */
export function drawCore(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, scale?: WalkScale) {
  const rows = m.static.core.rows.filter((r) => r.level === level), groups = coreGroups(m.plan, level);
  const sc = scale ?? walkScale(walkValues(m, 1));
  const groupOf = (link: string) => groups.find((g) => g.links.includes(link));
  for (const r of rows) { const g = r.core && groupOf(r.core.ref); if (g) tint(ctx, v, r.point, g.colour); }
  for (const g of groups) for (const id of g.links) {
    const p = stopPoint(m.plan, id, level)!, [x, y] = toScreen(v, p[0], p[1]);
    ctx.beginPath(); ctx.arc(x, y, 9, 0, 2 * Math.PI); ctx.lineWidth = 2.5; ctx.strokeStyle = g.colour; ctx.stroke();
  }
  for (const r of rows) marker(ctx, v, r.point, r.core ? walkColour(sc, r.core.s) : '#ffffff', r.core ? `${fmt(r.core.s, 0)} s` : 'no core');
  marginCallouts(ctx, v, m.plan, level, groups.map((g) => {
    const mine = rows.filter((r) => r.core && g.links.includes(r.core.ref));
    const lines = [`${g.name}${g.kind === 'lift' && g.links.length > 1 ? `: ${g.links.length} cars` : ''}`];
    if (g.kind === 'lift') {
      const els = m.elements.filter((e) => g.links.some((id) => e.id === `${id}:${level}`));
      const waits = els.reduce((s, e) => s + e.waits.mean, 0), delay = els.reduce((s, e) => s + e.delay.mean, 0);
      if (waits > 0) lines.push(`mean wait ${fmt(delay / waits, 1)} s`, `${fmt(waits, 0)} boardings/run`);
    }
    if (mine.length) lines.push(`nearest for ${mine.length} of ${rows.length} desks`, `mean walk ${fmt(mine.reduce((s, r) => s + r.core!.s, 0) / mine.length, 1)} s`);
    else lines.push('nearest for no desk');
    return { at: g.point, colour: g.colour, lines };
  }));
}
export function drawCirculation(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, per: string, clock: (t: number) => string): Hit[] {
  const hits: Hit[] = [];
  const all = m.elements.filter((e) => e.delay.mean > 0 && e.at.some((a) => a.level === level));
  const at = (e: (typeof all)[number]) => e.at.find((a) => a.level === level)!.point;
  // Lift cars of one bank (within GROUP_M of each other): one glyph, a bar per car (P6 review round 1, V3b).
  const banks = linkGroups(all.filter((x) => x.kind === 'lift'), at);
  const top = Math.max(1, ...all.map((e) => e.delay.mean));
  for (const g of banks.filter((b) => b.length > 1)) {
    const c = g.reduce((s, e) => [s[0] + at(e)[0] / g.length, s[1] + at(e)[1] / g.length], [0, 0]);
    const [x, y] = toScreen(v, c[0], c[1]), bw = 7, gap = 3, W = g.length * (bw + gap) - gap, H = 34;
    ctx.fillStyle = 'rgba(252,252,251,0.92)'; ctx.fillRect(x - W / 2 - 4, y - H - 4, W + 8, H + 8);
    ctx.strokeStyle = INK.axis; ctx.lineWidth = 1; ctx.strokeRect(x - W / 2 - 3.5, y - H - 3.5, W + 7, H + 7);
    g.forEach((e, k) => {
      const h = Math.max(2, (H * e.delay.mean) / top), bx = x - W / 2 + k * (bw + gap);
      ctx.fillStyle = rgb(rampAt(RAMP.orange, 0.35 + 0.65 * Math.min(1, e.max_queue.mean / 5))); ctx.fillRect(bx, y - h, bw, h);
    });
    ctx.strokeStyle = INK.primary; ctx.beginPath(); ctx.moveTo(x - W / 2 - 1, y + 0.5); ctx.lineTo(x + W / 2 + 1, y + 0.5); ctx.stroke();
    const sum = g.reduce((s, e) => s + e.delay.mean, 0), worst = g.reduce((b, e) => (e.worst_queue > b.worst_queue ? e : b), g[0]);
    const lines = [`Lift bank${bankName(g.map((e) => e.id)).replace(/^(?=.)/, ' ')} · ${g.length} cars`, `${fmt(sum, 0)} p·s lost ${per} in total (bar per car)`, `longest queue ${worst.worst_queue}${Number.isFinite(worst.worst_queue_t) ? ` at ${clock(worst.worst_queue_t)}` : ''} (${shortId(worst.id)})`];
    label(ctx, x + W / 2 + 8, y - H, lines, 1);
    hits.push({ x, y: y - H / 2, r: Math.max(14, W / 2 + 4), text: lines.join(' · '), kind: 'element', lines: [...lines, ...g.map((e) => `${shortId(e.id)}: ${fmt(e.waits.mean, 1)} waits/day · ${fmtStat(e.delay, 'p·s')} ${per}`)] });
  }
  const grouped = new Set(banks.filter((b) => b.length > 1).flat().map((e) => e.id));
  const els = all.filter((e) => !grouped.has(e.id));
  els.forEach((e, k) => {
    const p = e.at.find((a) => a.level === level)!.point, [x, y] = toScreen(v, p[0], p[1]);
    const r = 5 + 2.2 * Math.sqrt(e.delay.mean);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.globalAlpha = 0.35; ctx.fillStyle = rgb(rampAt(RAMP.orange, Math.min(1, e.max_queue.mean / 5))); ctx.fill(); ctx.globalAlpha = 1;
    ctx.lineWidth = 2; ctx.strokeStyle = RAMP.orange[5]; ctx.stroke();
    const lines = [e.label, `${fmtStat(e.delay, 'p·s')} lost ${per}`, `longest queue ${e.worst_queue}${Number.isFinite(e.worst_queue_t) ? ` at ${clock(e.worst_queue_t)}` : ''}`];
    if (k < 6) label(ctx, x + r + 4, y - 22, lines, 1);
    hits.push({ x, y, r: Math.max(8, r), text: lines.join(' · '), kind: 'element',
      lines: [e.label, `${fmt(e.waits.mean, 1)} waits/day`, `${fmtStat(e.delay, 'p·s')} lost ${per}`, lines[2], ...(e.width_m ? [`clear width ${fmt(e.width_m, 2)} m`] : [])] });
  });
  return hits;
}

/** Q3: desks tinted by the room of the tag nearest to them and dotted by walk time (no rays); rooms of the tag outlined.
 *  The capacity callout is drawn separately, last (`drawAmenityCallouts`). */
export function drawAmenity(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, tag: string, scale?: WalkScale) {
  const a = m.static.amenity.find((x) => x.tag === tag);
  if (!a) return;
  const sc = scale ?? walkScale(walkValues(m, 3, tag));
  const rooms = m.plan.rooms.filter((r) => r.tag === tag), colour = new Map(rooms.map((r, i) => [r.id, CATCH[i % CATCH.length]]));
  for (const r of a.rows.filter((x) => x.level === level && x.trip)) tint(ctx, v, r.point, colour.get(r.trip!.ref) ?? INK.muted);
  for (const room of rooms.filter((r) => r.level === level)) {
    ctx.beginPath();
    room.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath(); ctx.lineWidth = 3; ctx.strokeStyle = colour.get(room.id)!; ctx.stroke();
  }
  for (const r of a.rows.filter((x) => x.level === level)) marker(ctx, v, r.point, r.trip ? walkColour(sc, r.trip.s) : '#ffffff', r.trip ? `${fmt(r.trip.s, 0)} s${r.trip.levels ? ' ↕' : ''}` : 'none');
}

/** Q3 room-capacity callouts, drawn after the pins: at the room's edge, with a white halo, so nothing covers them. */
export function drawAmenityCallouts(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, tag: string) {
  for (const room of m.plan.rooms.filter((r) => r.tag === tag && r.level === level)) {
    const c = m.crowd.find((x) => x.room === room.id);
    if (!c) continue;
    const pts = room.polygon.map((p) => toScreen(v, p[0], p[1]));
    const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0])), yb = Math.max(...pts.map((p) => p[1]));
    const over = seatedTag(c.tag) && c.capacity > 0 && c.peak.mean > c.capacity;
    const lines = [displayName(room), `peak ${fmtStat(c.peak, '', 1)} / capacity ${c.capacity}${c.capacity > 0 ? ` (${fmt((100 * c.peak.mean) / c.capacity, 0)} %)` : ''}${over ? ' ⚠ over' : ''}`];
    ctx.font = `600 12px ${FONT}`;
    const w = Math.max(...lines.map((l, i) => { ctx.font = `${i ? 400 : 600} 12px ${FONT}`; return ctx.measureText(l).width; })) + 12, h = 16 * lines.length + 6;
    const x = Math.max(4, (x0 + x1) / 2 - w / 2), y = yb + 6;
    ctx.save();
    ctx.shadowColor = 'rgba(252,252,251,1)'; ctx.shadowBlur = 8;
    ctx.fillStyle = 'rgba(252,252,251,0.98)'; ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
    ctx.restore();
    ctx.strokeStyle = over ? '#b3261e' : INK.secondary; ctx.lineWidth = over ? 2 : 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    lines.forEach((l, i) => { ctx.font = `${i ? 400 : 600} 12px ${FONT}`; ctx.fillStyle = i ? INK.primary : INK.primary; ctx.fillText(l, x + 6, y + 15 + 16 * i); });
  }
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

/** What a hit is (R2F1): a finding pin, a "+N" pin cluster, a door callout, a Q2 element circle. */
export type HitKind = 'pin' | 'cluster' | 'door' | 'element';
/** Screen hit area of something drawn on the plan with its hover text (pins, door labels, rooms) and its click payload:
 *  finding ids (pin, cluster), the cluster key (fan-out toggle), popover lines (door, element: title first). */
export interface Hit { x: number; y: number; r: number; text: string; kind?: HitKind; ids?: string[]; key?: string; lines?: string[] }
/** Pins nearer than this on screen are one count badge (expanded while hovered) [px]. */
export const PIN_CLUSTER_PX = 14;

/**
 * Finding pins (P6 review round 1, V3): the active question's pins at full weight with their rank; other questions' pins
 * as grey hollow rings without a number; the selected one ringed. Pins closer than PIN_CLUSTER_PX share one badge
 * ("#2 +3": best rank and how many more), fanned out while the cursor is over it. Returns the hover hits.
 */
export function drawPins(ctx: CanvasRenderingContext2D, v: View, fs: readonly Finding[], level: string, selected: string | null, q: number | null = null, hover: readonly [number, number] | null = null, expanded: ReadonlySet<string> = new Set()): Hit[] {
  const pins = fs.filter((f) => f.pin && f.pin.level === level).map((f) => ({ f, p: toScreen(v, f.pin!.point[0], f.pin!.point[1]), active: q === null || f.q === q || f.id === selected }));
  // Greedy clusters by rank order (fs is sorted by rank).
  const clusters: { x: number; y: number; m: typeof pins }[] = [];
  for (const pn of pins) {
    const c = clusters.find((k) => Math.hypot(k.x - pn.p[0], k.y - pn.p[1]) < PIN_CLUSTER_PX);
    if (c) c.m.push(pn); else clusters.push({ x: pn.p[0], y: pn.p[1], m: [pn] });
  }
  const hits: Hit[] = [];
  const one = (x: number, y: number, ax: number, ay: number, pn: (typeof pins)[number]) => {
    const on = pn.f.id === selected, col = on ? SERIES[7] : INK.primary;
    if (pn.active) {
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(x, y + 7); ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, on ? 11 : 9, 0, 2 * Math.PI); ctx.fillStyle = col; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.font = `700 11px ${FONT}`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(String(pn.f.rank ?? ''), x, y + 4); ctx.textAlign = 'left';
    } else {
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(x, y + 6); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(137,135,129,0.55)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * Math.PI); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(137,135,129,0.55)'; ctx.stroke();
    }
    if (on) { ctx.beginPath(); ctx.arc(ax, ay, 18, 0, 2 * Math.PI); ctx.lineWidth = 2; ctx.strokeStyle = SERIES[7]; ctx.stroke(); }
    hits.push({ x, y, r: 11, text: `#${pn.f.rank} Q${pn.f.q} · ${pn.f.text}`, kind: 'pin', ids: [pn.f.id] });
  };
  for (const c of clusters) {
    if (c.m.length === 1) { one(c.x, c.y - 16, c.x, c.y, c.m[0]); continue; }
    // Fanned out while hovered, or after a click on its chip until the next click (R2F1).
    const key = c.m[0].f.id;
    const hot = expanded.has(key) || (!!hover && Math.hypot(hover[0] - c.x, hover[1] - (c.y - 16)) < 16 + (c.m.length - 1) * 12);
    if (hot) {
      // Fan out in a row above the point, each with its own stem.
      const n = c.m.length, gap = 24;
      c.m.forEach((pn, k) => one(c.x + (k - (n - 1) / 2) * gap, c.y - 26, c.x, c.y, pn));
      continue;
    }
    const act = c.m.filter((pn) => pn.active), lead = act[0] ?? c.m[0], more = c.m.length - 1;
    const label = act.length ? `#${lead.f.rank} +${more}` : `+${c.m.length}`;
    ctx.font = `700 11px ${FONT}`;
    const w = ctx.measureText(label).width + 12, x = c.x - w / 2, y = c.y - 26;
    ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x, y + 18); ctx.lineWidth = act.length ? 2 : 1; ctx.strokeStyle = act.length ? INK.primary : 'rgba(137,135,129,0.55)'; ctx.stroke();
    ctx.beginPath(); ctx.roundRect(x, y, w, 18, 9);
    if (act.length) { ctx.fillStyle = INK.primary; ctx.fill(); ctx.fillStyle = '#fff'; } else { ctx.fillStyle = 'rgba(252,252,251,0.9)'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(137,135,129,0.7)'; ctx.stroke(); ctx.fillStyle = INK.muted; }
    ctx.textAlign = 'center'; ctx.fillText(label, c.x, y + 13); ctx.textAlign = 'left';
    if (c.m.some((pn) => pn.f.id === selected)) { ctx.beginPath(); ctx.arc(c.x, c.y, 18, 0, 2 * Math.PI); ctx.lineWidth = 2; ctx.strokeStyle = SERIES[7]; ctx.stroke(); }
    hits.push({ x: c.x, y: y + 9, r: Math.max(12, w / 2), text: c.m.map((pn) => `#${pn.f.rank} Q${pn.f.q} · ${pn.f.text}`).join('\n'), kind: 'cluster', key, ids: c.m.map((pn) => pn.f.id) });
  }
  return hits;
}

/** Scale bar (a round length of about 1/5 of the canvas width) and the plan-frame +y arrow, bottom-left. */
export function drawScaleBar(ctx: CanvasRenderingContext2D, v: View, width: number, height: number) {
  const target = width / 5 / v.scale, steps = [1, 2, 5, 10, 20, 50, 100];
  const L = steps.reduce((b, s) => (s <= target ? s : b), 1), px = L * v.scale, x = 14, y = height - 14;
  ctx.fillStyle = 'rgba(252,252,251,0.9)'; ctx.fillRect(x - 6, y - 30, px + 200, 38);
  ctx.strokeStyle = INK.primary; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x, y); ctx.lineTo(x + px, y); ctx.lineTo(x + px, y - 5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + px / 2, y); ctx.lineTo(x + px / 2, y - 3); ctx.lineWidth = 1; ctx.stroke();
  ctx.font = `600 11px ${FONT}`; ctx.fillStyle = INK.primary; ctx.fillText(`${L} m`, x + px + 6, y + 1);
  // +y arrow (plan frame, spec §1.1; north is not part of contract 1).
  const ax = x + px + 48;
  ctx.beginPath(); ctx.moveTo(ax, y); ctx.lineTo(ax, y - 22); ctx.lineWidth = 1.5; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(ax - 4, y - 16); ctx.lineTo(ax, y - 23); ctx.lineTo(ax + 4, y - 16); ctx.stroke();
  ctx.font = `10px ${FONT}`; ctx.fillText('plan +y (true north not set)', ax + 5, y - 14);
  ctx.fillStyle = INK.muted; ctx.fillText(`1 : ${fmt(1 / v.scale * 96 / 0.0254, 0)} at 96 dpi`, x, y - 18);
}
