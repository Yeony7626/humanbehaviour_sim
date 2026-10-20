// Design-question overlays (P6 rework): evidence drawn on the plan at true scale, whole-run numbers over N seeds.
// (1) core: anchors coloured by walk time to the nearest core stop, assignment lines, stop labels with use and wait;
// (2) circulation: pinch points sized by time lost queueing, with the number; (3) amenity: anchors coloured by walk time
// to the selected amenity tag, rooms outlined with peak ÷ capacity; (4) collaboration: encounters counted per 1 m cell
// as true-scale squares with the count. Plus finding pins, a scale bar and the plan-frame axis.
import type { Plan, Pt } from '@behavior-sim/sim-core';
import type { DesignModel } from '../app/design/model';
import { ENC_CELL_M, isWc, seatedTag } from '../app/design/model';
import { positiveQuantile } from './grid';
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
  return scaleOfEdges(edges);
}
/** Fixed absolute walk-time bins [s] (P6 visual review round 3, R3-FIX8c): the same breaks in every plan, in both A/B
 *  panes and in the PNG export, so a colour means the same walk everywhere. Core < 10 / 10–15 / 15–20 / 20–25 / ≥ 25 s;
 *  amenities < 10 / 10–15 / 15–20 / 20–30 / 30–40 / ≥ 40 s (A: the brief's "<10/15/20/30/≥40" read as these edges). */
export const WALK_BINS_S = { core: [10, 15, 20, 25], amenity: [10, 15, 20, 30, 40] } as const;
/** The walk scale of a Q1 / Q3 view: fixed absolute bins, or quantiles of this run's desks when `relative`. */
export function walkScaleFor(values: readonly number[], q: 1 | 3, relative = false): WalkScale {
  return relative ? walkScale(values) : scaleOfEdges(q === 1 ? WALK_BINS_S.core : WALK_BINS_S.amenity);
}
/** "walk to core, s: < 10 | 10–15 | … | ≥ 25" (PNG footer, R3-FIX8c). */
export const walkBinsText = (sc: WalkScale, what: string) => `${what} [s]: ${sc.labels.join(' | ')}`;
function scaleOfEdges(edgesIn: readonly number[]): WalkScale {
  const edges = [...edgesIn];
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
function tint(ctx: CanvasRenderingContext2D, v: View, p: Pt, colour: string, alpha = 0.32) {
  const [x, y] = toScreen(v, p[0], p[1]), h = 0.7 * v.scale;
  ctx.globalAlpha = alpha; ctx.fillStyle = colour; ctx.fillRect(x - h, y - h, 2 * h, 2 * h); ctx.globalAlpha = 1;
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
function marginCallouts(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string, items: { at: Pt; colour: string; lines: string[]; key?: string; dim?: boolean }[]): Hit[] {
  const hits: Hit[] = [];
  if (!items.length) return hits;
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
    ctx.globalAlpha = it.dim ? 0.45 : 1;
    ctx.fillStyle = 'rgba(252,252,251,0.96)'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = it.dim === false ? it.colour : INK.axis; ctx.lineWidth = it.dim === false ? 2 : 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); ctx.lineWidth = 1;
    ctx.fillStyle = it.colour; ctx.fillRect(x + 5, y + 6, 9, 9);
    it.lines.forEach((l, i) => { ctx.font = `${i ? 400 : 600} 11px ${FONT}`; ctx.fillStyle = i ? INK.secondary : INK.primary; ctx.fillText(l, x + 18, y + 14 + 14 * i, w - 22); });
    ctx.globalAlpha = 1;
    // Click target (R3-FIX1e): the whole box; the App highlights that core's catchment and opens its row.
    if (it.key) hits.push({ x: x + w / 2, y: y + h / 2, r: Math.max(12, Math.min(w, h) / 2 + 4), box: [x, y, x + w, y + h], text: `${it.lines.join(' · ')} · click to highlight its catchment`, kind: 'core', key: it.key, lines: it.lines });
    y += h + 6;
  });
  return hits;
}

/** Q1 (P6 review round 1, A6 / V6): each desk tinted by the core group nearest to it (catchment) and dotted by its
 *  walk time (data-driven bins); per-group numbers in a margin column with leaders; no per-desk rays. */
export function drawCore(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, scale?: WalkScale, hi: string | null = null): Hit[] {
  const rows = m.static.core.rows.filter((r) => r.level === level), groups = coreGroups(m.plan, level);
  const sc = scale ?? walkScale(walkValues(m, 1));
  const groupOf = (link: string) => groups.find((g) => g.links.includes(link));
  // Highlighted core (R3-FIX1e): its catchment at full tint, the others dimmed.
  const on = (g: CoreGroup | undefined) => !hi || !groups.some((x) => x.key === hi) || g?.key === hi;
  for (const r of rows) { const g = r.core && groupOf(r.core.ref); if (g) tint(ctx, v, r.point, g.colour, !hi ? 0.32 : on(g) ? 0.5 : 0.07); }
  for (const g of groups) for (const id of g.links) {
    const p = stopPoint(m.plan, id, level)!, [x, y] = toScreen(v, p[0], p[1]);
    ctx.globalAlpha = on(g) ? 1 : 0.3;
    ctx.beginPath(); ctx.arc(x, y, 9, 0, 2 * Math.PI); ctx.lineWidth = hi && on(g) ? 4 : 2.5; ctx.strokeStyle = g.colour; ctx.stroke();
    ctx.globalAlpha = 1;
  }
  for (const r of rows) {
    const g = r.core ? groupOf(r.core.ref) : undefined;
    if (!on(g)) ctx.globalAlpha = 0.3;
    marker(ctx, v, r.point, r.core ? walkColour(sc, r.core.s) : '#ffffff', r.core ? `${fmt(r.core.s, 0)} s` : 'no core');
    ctx.globalAlpha = 1;
  }
  return marginCallouts(ctx, v, m.plan, level, groups.map((g) => {
    const mine = rows.filter((r) => r.core && g.links.includes(r.core.ref));
    const lines = [`${g.name}${g.kind === 'lift' && g.links.length > 1 ? `: ${g.links.length} cars` : ''}`];
    if (g.kind === 'lift') {
      const els = m.elements.filter((e) => g.links.some((id) => e.id === `${id}:${level}`));
      const waits = els.reduce((s, e) => s + e.waits.mean, 0), delay = els.reduce((s, e) => s + e.delay.mean, 0);
      if (waits > 0) lines.push(`mean wait ${fmt(delay / waits, 1)} s`, `${fmt(waits, 0)} boardings/run`);
    }
    if (mine.length) lines.push(`nearest for ${mine.length} of ${rows.length} desks`, `mean walk ${fmt(mine.reduce((s, r) => s + r.core!.s, 0) / mine.length, 1)} s`);
    else lines.push('nearest for no desk');
    return { at: g.point, colour: g.colour, lines, key: g.key, dim: hi && groups.some((x) => x.key === hi) ? g.key !== hi : undefined };
  }));
}
/** Lines of a core group's margin callout (the legend chip opens the same row, R3-FIX1e). */
export function coreGroupLines(m: DesignModel, key: string): { name: string; lines: string[] } | null {
  for (const l of m.plan.levels) {
    const g = coreGroups(m.plan, l.id).find((x) => x.key === key);
    if (!g) continue;
    const rows = m.static.core.rows.filter((r) => r.level === l.id), mine = rows.filter((r) => r.core && g.links.includes(r.core.ref));
    const lines: string[] = [`${l.id}: nearest core for ${mine.length} of ${rows.length} desks`];
    if (mine.length) lines.push(`mean walk ${fmt(mine.reduce((s, r) => s + r.core!.s, 0) / mine.length, 1)} s · longest ${fmt(Math.max(...mine.map((r) => r.core!.s)), 1)} s`);
    if (g.kind === 'lift') {
      const els = m.elements.filter((e) => g.links.some((id) => e.id === `${id}:${l.id}`));
      const waits = els.reduce((s, e) => s + e.waits.mean, 0), delay = els.reduce((s, e) => s + e.delay.mean, 0);
      if (waits > 0) lines.push(`mean lift wait ${fmt(delay / waits, 1)} s over ${fmt(waits, 0)} boardings/day`);
    }
    return { name: g.name, lines };
  }
  return null;
}
export function drawCirculation(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, per: string, clock: (t: number) => string): Hit[] {
  const hits: Hit[] = [];
  const all = m.elements.filter((e) => e.delay.mean > 0 && e.at.some((a) => a.level === level));
  const at = (e: (typeof all)[number]) => e.at.find((a) => a.level === level)!.point;
  // Lift cars of one bank (within GROUP_M of each other): one glyph, a bar per car (P6 review round 1, V3b).
  const banks = linkGroups(all.filter((x) => x.kind === 'lift'), at);
  const top = Math.max(1, ...all.map((e) => e.delay.mean));
  // Label-vs-marker pass (R3-FIX4d on Q2): every circle and bank glyph is an obstacle before any label is placed.
  for (const e of all) { const [x, y] = toScreen(v, at(e)[0], at(e)[1]), r = 5 + 2.2 * Math.sqrt(e.delay.mean); placed.push([x - r - 2, y - r - 2, x + r + 2, y + r + 2]); }
  for (const g of banks.filter((b) => b.length > 1)) {
    const c = g.reduce((s, e) => [s[0] + at(e)[0] / g.length, s[1] + at(e)[1] / g.length], [0, 0]), [x, y] = toScreen(v, c[0], c[1]), W = g.length * 10 - 3;
    placed.push([x - W / 2 - 5, y - 39, x + W / 2 + 5, y + 5]);
  }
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

/** Encounter cells of a model that lie in a WC room (R3-FIX7): a model artefact (no stall targets), masked by default. */
const wcCellCache = new WeakMap<DesignModel, Set<DesignModel['enc'][number]>>();
export function wcCells(m: DesignModel): Set<DesignModel['enc'][number]> {
  let s = wcCellCache.get(m);
  if (s) return s;
  const wcs = m.plan.rooms.filter((r) => isWc(r.tag));
  s = new Set(m.enc.filter((c) => wcs.some((r) => r.level === c.level && inPolyPt(r.polygon, c.x0 + ENC_CELL_M / 2, c.y0 + ENC_CELL_M / 2))));
  wcCellCache.set(m, s);
  return s;
}
/** Encounter value of a cell for the chosen kinds. */
export const encVal = (c: DesignModel['enc'][number], kinds: 'pc' | 'co') => (kinds === 'pc' ? c.planned + c.chance : c.copresence);
/** Colour-scale top of the encounter map (R3-FIX7): the 98th percentile of the non-WC cells with a value, so a WC
 *  artefact cell never sets the scale; cells above it draw in the end colour ("≥ top"). */
export function encScaleTop(m: DesignModel, kinds: 'pc' | 'co'): number {
  const wc = wcCells(m);
  return positiveQuantile(m.enc.filter((c) => !wc.has(c)).map((c) => encVal(c, kinds)), 0.98);
}
/** WC rooms hatched (R3-FIX7): "model artefact: no stall targets". */
function hatchWcs(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string) {
  ctx.save();
  for (const r of plan.rooms.filter((x) => x.level === level && isWc(x.tag))) {
    ctx.beginPath();
    r.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath();
    ctx.save(); ctx.clip();
    const xs = r.polygon.map((p) => toScreen(v, p[0], p[1])), x0 = Math.min(...xs.map((q) => q[0])), x1 = Math.max(...xs.map((q) => q[0])), y0 = Math.min(...xs.map((q) => q[1])), y1 = Math.max(...xs.map((q) => q[1]));
    ctx.fillStyle = 'rgba(232,231,226,0.85)'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeStyle = 'rgba(82,81,78,0.45)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let k = x0 - (y1 - y0); k < x1; k += 6) { ctx.moveTo(k, y1); ctx.lineTo(k + (y1 - y0), y0); }
    ctx.stroke(); ctx.restore();
  }
  ctx.restore();
}

/** Encounter squares; `max` is the shared colour-scale top (pass the A ∪ B top when comparing), default the p98 of the
 *  non-WC cells. WC rooms are hatched and their cells left out unless `showWc` (R3-FIX7). Returns the top used. */
export function drawEncounters(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, kinds: 'pc' | 'co', max?: number, showWc = false): number {
  const wc = wcCells(m);
  const cells = m.enc.filter((c) => c.level === level && encVal(c, kinds) > 0 && (showWc || !wc.has(c)));
  const top = max ?? encScaleTop(m, kinds);
  if (!showWc) hatchWcs(ctx, v, m.plan, level);
  if (!(top > 0)) return 0;
  const ramp = kinds === 'pc' ? RAMP.orange : RAMP.blue;
  for (const c of cells) {
    const val = encVal(c, kinds), u = Math.min(1, val / top);
    const [x, y] = toScreen(v, c.x0, c.y0 + ENC_CELL_M), s = ENC_CELL_M * v.scale;
    ctx.fillStyle = rgb(rampAt(ramp, 0.15 + 0.85 * Math.sqrt(u))); ctx.fillRect(x, y, s, s);
    ctx.strokeStyle = 'rgba(11,11,11,0.25)'; ctx.lineWidth = 0.5; ctx.strokeRect(x, y, s, s);
    if (v.scale >= 22) { ctx.font = `600 10px ${FONT}`; ctx.fillStyle = u > 0.5 ? '#fff' : INK.primary; ctx.textAlign = 'center'; ctx.fillText(fmt(val, 1), x + s / 2, y + s / 2 + 3); ctx.textAlign = 'left'; }
  }
  return top;
}
function inPolyPt(p: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}

/** What a hit is (R2F1): a finding pin, a "+N" pin cluster, a door callout, a Q2 element circle. */
export type HitKind = 'pin' | 'cluster' | 'door' | 'element' | 'core';
/** Screen hit area of something drawn on the plan with its hover text (pins, door labels, rooms) and its click payload:
 *  finding ids (pin, cluster), the cluster key (fan-out toggle), popover lines (door, element: title first). */
export interface Hit { x: number; y: number; r: number; text: string; kind?: HitKind; ids?: string[]; key?: string; lines?: string[]; /** Rectangular hit area (callout boxes); else the circle x, y, r. */ box?: [number, number, number, number] }
/** Pins nearer than this on screen are one count badge (expanded while hovered) [px]. */
export const PIN_CLUSTER_PX = 14;

/** Pin heads sit off the point they mark (R3-FIX7): PIN_DX right and PIN_DY up, joined by a leader, so the data cell
 *  under a pin stays visible. */
export const PIN_DX = 12, PIN_DY = -22;
export const pinHead = (x: number, y: number): [number, number] => [x + PIN_DX, y + PIN_DY];

/** A drawn "+N" pin cluster (R3-FIX1c): the legend line is generated from it. */
export interface DrawnCluster { lead: number | undefined; more: number; ids: string[] }
/** Clusters drawn by the last drawPins call. */
export const drawnClusters: DrawnCluster[] = [];

/**
 * Finding pins (P6 review round 1, V3): the active question's pins at full weight with their rank; other questions' pins
 * as grey hollow rings without a number and without a hit area (R3-FIX2a: a click never jumps to another question's
 * finding); the selected one ringed. Pins closer than PIN_CLUSTER_PX share one badge ("#2 +3": best rank and how many
 * more), fanned out while the cursor is over it or after a click: then every member draws at full size with its rank,
 * whatever its question (R3-FIX1c). Heads sit PIN_DX / PIN_DY off the marked point with a leader. Returns the hits.
 */
export function drawPins(ctx: CanvasRenderingContext2D, v: View, fs: readonly Finding[], level: string, selected: string | null, q: number | null = null, hover: readonly [number, number] | null = null, expanded: ReadonlySet<string> = new Set()): Hit[] {
  drawnClusters.length = 0;
  const pins = fs.filter((f) => f.pin && f.pin.level === level).map((f) => ({ f, p: toScreen(v, f.pin!.point[0], f.pin!.point[1]), active: q === null || f.q === q || f.id === selected }));
  // Greedy clusters by rank order (fs is sorted by rank).
  const clusters: { x: number; y: number; m: typeof pins }[] = [];
  for (const pn of pins) {
    const c = clusters.find((k) => Math.hypot(k.x - pn.p[0], k.y - pn.p[1]) < PIN_CLUSTER_PX);
    if (c) c.m.push(pn); else clusters.push({ x: pn.p[0], y: pn.p[1], m: [pn] });
  }
  const hits: Hit[] = [];
  /** Leader from the marked point (a 2 px gap left at the point) to the head. */
  const leader = (ax: number, ay: number, x: number, y: number, w: number, col: string) => {
    const dx = x - ax, dy = y - ay, l = Math.hypot(dx, dy) || 1;
    ctx.beginPath(); ctx.moveTo(ax + (dx / l) * 2, ay + (dy / l) * 2); ctx.lineTo(x, y); ctx.lineWidth = w; ctx.strokeStyle = col; ctx.stroke();
    ctx.beginPath(); ctx.arc(ax, ay, 1.8, 0, 2 * Math.PI); ctx.fillStyle = col; ctx.fill();
  };
  const one = (x: number, y: number, ax: number, ay: number, pn: (typeof pins)[number], forceActive = false) => {
    const on = pn.f.id === selected, col = on ? SERIES[7] : INK.primary, active = pn.active || forceActive;
    if (active) {
      leader(ax, ay, x, y, 1.5, col);
      ctx.beginPath(); ctx.arc(x, y, on ? 11 : 9, 0, 2 * Math.PI); ctx.fillStyle = col; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.font = `700 11px ${FONT}`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(String(pn.f.rank ?? ''), x, y + 4); ctx.textAlign = 'left';
      hits.push({ x, y, r: 11, text: `#${pn.f.rank} Q${pn.f.q} · ${pn.f.text}`, kind: 'pin', ids: [pn.f.id] });
    } else {
      leader(ax, ay, x, y, 1, 'rgba(137,135,129,0.55)');
      ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * Math.PI); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(137,135,129,0.55)'; ctx.stroke();
    }
    if (on) { ctx.beginPath(); ctx.arc(ax, ay, 18, 0, 2 * Math.PI); ctx.lineWidth = 2; ctx.strokeStyle = SERIES[7]; ctx.stroke(); }
  };
  for (const c of clusters) {
    const [hx, hy] = pinHead(c.x, c.y);
    if (c.m.length === 1) { one(hx, hy, c.x, c.y, c.m[0]); continue; }
    const key = c.m[0].f.id;
    const act = c.m.filter((pn) => pn.active), lead = act[0] ?? c.m[0], more = c.m.length - 1;
    // Fanned out while hovered, or after a click on its chip until the next click (R2F1): full-size pins with rank.
    const hot = expanded.has(key) || (!!hover && Math.hypot(hover[0] - hx, hover[1] - hy) < 16 + (c.m.length - 1) * 12);
    if (hot) {
      const gap = 24;
      c.m.forEach((pn, k) => one(hx + k * gap, hy - 6, c.x, c.y, pn, true));
      continue;
    }
    if (act.length) drawnClusters.push({ lead: lead.f.rank, more, ids: c.m.map((pn) => pn.f.id) });
    const label = act.length ? `#${lead.f.rank} +${more}` : `+${c.m.length}`;
    ctx.font = `700 11px ${FONT}`;
    const w = ctx.measureText(label).width + 12, x = hx - 8, y = hy - 9;
    leader(c.x, c.y, x + 8, y + 18, act.length ? 1.5 : 1, act.length ? INK.primary : 'rgba(137,135,129,0.55)');
    ctx.beginPath(); ctx.roundRect(x, y, w, 18, 9);
    if (act.length) { ctx.fillStyle = INK.primary; ctx.fill(); ctx.fillStyle = '#fff'; } else { ctx.fillStyle = 'rgba(252,252,251,0.9)'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(137,135,129,0.7)'; ctx.stroke(); ctx.fillStyle = INK.muted; }
    ctx.textAlign = 'center'; ctx.fillText(label, x + w / 2, y + 13); ctx.textAlign = 'left';
    if (c.m.some((pn) => pn.f.id === selected)) { ctx.beginPath(); ctx.arc(c.x, c.y, 18, 0, 2 * Math.PI); ctx.lineWidth = 2; ctx.strokeStyle = SERIES[7]; ctx.stroke(); }
    // Only a chip with a pin of this question is clickable (R3-FIX2a).
    if (act.length) hits.push({ x: x + w / 2, y: y + 9, r: Math.max(12, w / 2), text: `${c.m.map((pn) => `#${pn.f.rank} Q${pn.f.q} · ${pn.f.text}`).join('\n')}\nclick to fan out`, kind: 'cluster', key, ids: c.m.map((pn) => pn.f.id) });
  }
  return hits;
}

/** Legend line of the first "+N" cluster drawn (R3-FIX1c), or '' when none is drawn on this tab and plan. */
export function clusterHint(cs: readonly DrawnCluster[]): string {
  const c = cs[0];
  if (!c) return '';
  return `#${c.lead ?? '–'} +${c.more} = pin ${c.lead ?? '–'} and ${c.more} more here (click to fan out)`;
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
