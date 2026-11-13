// Design-question overlays (P6 rework): evidence drawn on the plan at true scale, whole-run numbers over N seeds.
// (1) core: anchors coloured by walk time to the nearest core stop, assignment lines, stop labels with use and wait;
// (2) circulation: pinch points sized by time lost queueing, with the number; (3) amenity: anchors coloured by walk time
// to the selected amenity tag, rooms outlined with peak ÷ capacity; (4) collaboration: encounters counted per 1 m cell
// as true-scale squares with the count. Plus finding pins, a scale bar and the plan-frame axis.
import type { Plan, Pt } from '@behavior-sim/sim-core';
import type { DesignModel } from '../app/design/model';
import { amenityLabel, designElements, ENC_CELL_M, isWc, seatedTag } from '../app/design/model';
import { positiveQuantile } from './grid';
import { aRun, bankName, exitWords, linkGroups, pinLabel, PS, type Finding } from '../app/design/findings';
import { formatMeanCI } from '../charts/format';
import { CATCH_GREYS, HALO, INK, luminance, OVER, PLAN, RAMPS, rgb, rampAt, SELECTION, WHITE, withAlpha } from '../view/theme';
import { toScreen, type View } from '../view/transform';
import { fmt } from '../charts/core';
import { THRESHOLDS } from '../app/design/thresholds';
import { carName, deskName, displayName, levelName, roomName, verticalName } from '../app/names';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/**
 * Walk-time colour scale for desk dots (P6 review round 1, A6 / V6): bins from the data shown — quintile edges of the
 * walk times, rounded to whole seconds (one scale for A ∪ B in a comparison) — so neighbouring bins split the desks;
 * one warm walk-time ramp light → dark (R4-FIX3 walkTime role; never violet, never a B − A hue).
 */
export interface WalkScale { edges: number[]; colours: string[]; labels: string[] }
const WALK_RAMP = RAMPS.walkTime;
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

/** Desk dot: fill = walk-time bin; no per-desk text below 30 px/m (the margin callouts carry the numbers). Returns its
 *  screen centre and radius (the dot's hit area, R5-FIX3). */
function marker(ctx: CanvasRenderingContext2D, v: View, p: Pt, fill: string, text?: string): [number, number, number] {
  const [x, y] = toScreen(v, p[0], p[1]), r = Math.max(3.5, 0.28 * v.scale);
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fillStyle = fill; ctx.fill();
  ctx.lineWidth = 1; ctx.strokeStyle = INK.primary; ctx.stroke();
  if (text && v.scale >= 30) { ctx.font = `600 10px ${FONT}`; ctx.fillStyle = INK.primary; ctx.fillText(text, x + r + 2, y + 3); }
  return [x, y, r];
}

/** Where a walk time sits among all the desks (R5-FIX3 popovers): "slowest 10 % of desks", "fastest 10 %", or "slower
 *  than 62 % of desks". `sorted` ascending. */
export function walkRank(sorted: readonly number[], s: number, noun = 'desks'): string {
  if (!sorted.length) return '';
  let below = 0;
  while (below < sorted.length && sorted[below] < s) below++;
  const p = below / sorted.length;
  return p >= 0.9 ? `slowest 10 % of ${noun}` : p < 0.1 ? `fastest 10 % of ${noun}` : `slower than ${Math.round(100 * p)} % of ${noun}`;
}
/** Popover of a Q1 / Q3 desk dot (R5-FIX3): "Desk 8, row 6, Open Plan (east wing, south): 23.6 s / 31.6 m to ST-4 ·
 *  Stair; slowest 10 % of desks". */
export function deskDotLines(plan: Plan, anchor: string, trip: { s: number; m: number; levels?: number } | null | undefined, to: string, sorted: readonly number[]): string[] {
  const name = deskName(plan, anchor);
  if (!trip) return [name, `no route to ${to}`];
  return [name, `${fmt(trip.s, 1)} s / ${fmt(trip.m, 1)} m to ${to}${trip.levels ? ' (changes floor)' : ''}`, walkRank(sorted, trip.s)];
}

/** Catchment tint under a desk: a true-scale 1.4 m square in the grey of its nearest core / amenity room. */
function tint(ctx: CanvasRenderingContext2D, v: View, p: Pt, colour: string, alpha = 0.32) {
  const [x, y] = toScreen(v, p[0], p[1]), h = 0.7 * v.scale;
  ctx.globalAlpha = alpha; ctx.fillStyle = colour; ctx.fillRect(x - h, y - h, 2 * h, 2 * h); ctx.globalAlpha = 1;
}

const stopPoint = (plan: Plan, link: string, level: string): Pt | undefined => plan.vertical_links.find((v) => v.id === link)?.stops.find((s) => s.level === level)?.point;

/** Catchment identity (R4-FIX3 coreIdentity role): neutral greys told apart by a letter on the ring and the chip, never a
 *  categorical hue. Q3 catchments with more than MAX_TINTED rooms are labelled by name and not tinted. */
export const CATCH = CATCH_GREYS;
export const MAX_TINTED = 6;
/** Letter of the i-th catchment ("A", "B", …). */
export const catchLetter = (i: number) => String.fromCharCode(65 + (i % 26));
/** A letter in a small ink disc (core ring, Q3 room): the catchment's identity. */
function letterDisc(ctx: CanvasRenderingContext2D, x: number, y: number, letter: string, r = 7) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fillStyle = INK.primary; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = WHITE; ctx.stroke();
  ctx.font = `700 ${r + 2}px ${FONT}`; ctx.fillStyle = WHITE; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(letter, x, y + 0.5);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
}

/** One core group on a level: a lift bank (cars within GROUP_M) or one stair. */
export interface CoreGroup { key: string; name: string; links: string[]; kind: 'lift' | 'stair'; point: Pt; colour: string; letter: string }
export function coreGroups(plan: Plan, level: string): CoreGroup[] {
  const stops = plan.vertical_links.flatMap((l) => { const p = stopPoint(plan, l.id, level); return p ? [{ l, p }] : []; });
  const lifts = stops.filter((s) => s.l.type === 'elevator');
  const out: { kind: 'lift' | 'stair'; m: typeof stops }[] = [
    ...linkGroups(lifts, (s) => s.p).map((m) => ({ kind: 'lift' as const, m })),
    ...stops.filter((s) => s.l.type !== 'elevator').map((s) => ({ kind: 'stair' as const, m: [s] })),
  ];
  return out.map((g, i) => {
    const ids = g.m.map((s) => s.l.id), n = bankName(ids);
    // Plain names (R5-FIX2): never a raw link id.
    const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
    const name = g.kind === 'lift' ? (g.m.length > 1 ? `Lift bank${n ? ` ${n}` : ''}` : cap(verticalName(plan, ids[0]))) : verticalName(plan, ids[0], level);
    return { key: ids.join('+'), name: `${catchLetter(i)} · ${name}`, links: ids, kind: g.kind, point: [g.m.reduce((s, x) => s + x.p[0], 0) / g.m.length, g.m.reduce((s, x) => s + x.p[1], 0) / g.m.length] as Pt, colour: CATCH[i % CATCH.length], letter: catchLetter(i) };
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
function marginCallouts(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string, items: { at: Pt; colour: string; lines: string[]; key?: string; dim?: boolean; letter?: string }[]): Hit[] {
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
    // Leader as a dashed elbow outside the plate (R4-FIX8d): across from the box to the plate's edge, then to the anchor.
    leaderElbow(ctx, ex, ey, it.s[0], it.s[1], INK.secondary);
    designRects.push([x, y, x + w, y + h]);
    ctx.globalAlpha = it.dim ? 0.45 : 1;
    ctx.fillStyle = 'rgba(252,252,251,0.96)'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = it.dim === false ? it.colour : INK.axis; ctx.lineWidth = it.dim === false ? 2 : 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); ctx.lineWidth = 1;
    if (it.letter) letterDisc(ctx, x + 10, y + 10, it.letter, 6); else { ctx.fillStyle = it.colour; ctx.fillRect(x + 5, y + 6, 9, 9); }
    it.lines.forEach((l, i) => { ctx.font = `${i ? 400 : 600} 11px ${FONT}`; ctx.fillStyle = i ? INK.secondary : INK.primary; ctx.fillText(l, x + 18, y + 14 + 14 * i, w - 22); });
    ctx.globalAlpha = 1;
    // Click target (R3-FIX1e): the whole box; the App highlights that core's catchment and opens its row.
    if (it.key) hits.push({ x: x + w / 2, y: y + h / 2, r: Math.max(12, Math.min(w, h) / 2 + 4), box: [x, y, x + w, y + h], text: `${it.lines.join(' · ')} · click to highlight its catchment`, kind: 'core', key: it.key, lines: it.lines });
    y += h + 6;
  });
  return hits;
}

/** A callout leader (R4-FIX8d): a coloured dashed elbow — horizontal from the box, then straight to the anchor — so it
 *  never reads as a wall; a dot at the anchor. */
export function leaderElbow(ctx: CanvasRenderingContext2D, bx: number, by: number, ax: number, ay: number, colour: string) {
  ctx.save(); ctx.strokeStyle = colour; ctx.lineWidth = 1; ctx.globalAlpha = 0.85; ctx.setLineDash([4, 3]);
  const kx = ax + Math.sign(bx - ax) * Math.min(Math.abs(bx - ax), Math.abs(by - ay));
  ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(kx, by); ctx.lineTo(ax, ay); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(ax, ay, 2.5, 0, 2 * Math.PI); ctx.fillStyle = colour; ctx.fill(); ctx.restore();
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
  for (const g of groups) {
    ctx.globalAlpha = on(g) ? 1 : 0.3;
    for (const id of g.links) {
      const p = stopPoint(m.plan, id, level)!, [x, y] = toScreen(v, p[0], p[1]);
      ctx.beginPath(); ctx.arc(x, y, 9, 0, 2 * Math.PI); ctx.lineWidth = hi && on(g) ? 4 : 2.5; ctx.strokeStyle = INK.secondary; ctx.stroke();
    }
    // The core's letter on its ring (R4-FIX3 coreIdentity): the same letter as its chip and margin box.
    const [gx, gy] = toScreen(v, g.point[0], g.point[1]);
    letterDisc(ctx, gx + 11, gy - 11, g.letter);
    ctx.globalAlpha = 1;
  }
  // Every desk dot answers a click and a hover in its own terms (R5-FIX3).
  const dotHits: Hit[] = [], sorted = walkValues(m, 1).sort((a, b) => a - b);
  for (const r of rows) {
    const g = r.core ? groupOf(r.core.ref) : undefined;
    if (!on(g)) ctx.globalAlpha = 0.3;
    const [x, y, rr] = marker(ctx, v, r.point, r.core ? walkColour(sc, r.core.s) : WHITE, r.core ? `${fmt(r.core.s, 0)} s` : 'no core');
    ctx.globalAlpha = 1;
    const lines = deskDotLines(m.plan, r.anchor, r.core, r.core ? verticalName(m.plan, r.core.ref, level) : 'a stair or lift', sorted);
    // Egress (owner decision 2026-10-20, item 8): metres to the nearest exit-stair door against the code limit.
    if (r.exit) lines.push(egressLine(r.exit.m, exitWords(m.plan)));
    dotHits.push({ x, y, r: Math.max(5, rr + 1), text: `${lines[0]}: ${lines.slice(1).join('; ')}`, kind: 'mark', lines });
  }
  // Dwell places of a level without desks (spec §11, step 1) are ringed the same way.
  ringEgress(ctx, v, [...rows, ...(m.static.places ?? []).filter((p) => p.level === level)]);
  return [...dotHits, ...marginCallouts(ctx, v, m.plan, level, groups.map((g) => {
    const mine = rows.filter((r) => r.core && g.links.includes(r.core.ref));
    const lines = [`${g.name}${g.kind === 'lift' && g.links.length > 1 ? `: ${g.links.length} cars` : ''}`];
    if (g.kind === 'lift') {
      const els = m.elements.filter((e) => g.links.some((id) => e.id === `${id}:${level}`));
      const waits = els.reduce((s, e) => s + e.waits.mean, 0);
      // The wait is the lift model's (assumed interval), not a plan result (R4-FIX2d); the same field as the Q1 table's
      // "Lift wait (mean)" row (R5-FIX9).
      if (waits > 0) lines.push(m.metrics.lift_wait_mean_s ? `lift wait ${formatMeanCI(m.metrics.lift_wait_mean_s, 's')} (model)` : 'lift wait: no boardings', 'all lifts, assumed interval', `${fmt(waits, 0)} boardings ${aRun(m.config)} here`);
    }
    if (mine.length) lines.push(`nearest for ${mine.length} of ${rows.length} desks`, `mean walk ${fmt(mine.reduce((s, r) => s + r.core!.s, 0) / mine.length, 1)} s`);
    else lines.push('nearest for no desk');
    return { at: g.point, colour: g.colour, lines, key: g.key, letter: g.letter, dim: hi && groups.some((x) => x.key === hi) ? g.key !== hi : undefined };
  }))];
}
/** Held in a crowd under the Q2 circles (owner decision 2026-10-20, item 3): each room where people are held by full
 *  spots is tinted by seconds held per person who arrived (one scale: the plan's worst zone at full tint) and labelled
 *  "held 21.6 s / person" at its label anchor; hover and click give the numbers. Rooms under 0.5 s per person are
 *  left blank (they would print "0"). */
export function drawHeld(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, per: string): Hit[] {
  const zones = (m.held ?? []).filter((z) => z.room && z.level === level && z.perPerson.mean >= 0.5);
  const hits: Hit[] = [];
  if (!zones.length) return hits;
  const top = Math.max(...(m.held ?? []).map((z) => z.perPerson.mean));
  for (const z of zones) {
    const room = m.plan.rooms.find((r) => r.id === z.room);
    if (!room) continue;
    const k = Math.min(1, z.perPerson.mean / top);
    ctx.save(); ctx.beginPath();
    room.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath(); ctx.globalAlpha = 0.12 + 0.33 * k; ctx.fillStyle = rgb(rampAt(RAMPS.queueLoss, 0.25 + 0.6 * k)); ctx.fill();
    ctx.globalAlpha = 1; ctx.setLineDash([5, 3]); ctx.lineWidth = 1.5; ctx.strokeStyle = RAMPS.queueLoss[4]; ctx.stroke(); ctx.restore();
    const ps = room.polygon.map((p) => toScreen(v, p[0], p[1]));
    const x = ps.reduce((s, p) => s + p[0], 0) / ps.length, y = ps.reduce((s, p) => s + p[1], 0) / ps.length;
    const text = `held ${formatMeanCI(z.perPerson, 's')} / person`;
    ctx.save(); ctx.font = `600 11px ${FONT}`; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = HALO; ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y + 16); ctx.fillStyle = INK.primary; ctx.fillText(text, x, y + 16); ctx.restore();
    const lines = [`${z.name}: held in a crowd`, `${formatMeanCI(z.perPerson, 's')} a day per person who arrived`, `${formatMeanCI(z.stat, PS)} ${per}`, 'stopped by a full 1 m spot, not a queue'];
    hits.push({ x, y: y + 12, r: 14, text: lines.join(' · '), kind: 'mark', lines });
  }
  return hits;
}

/** "23.4 m to an exit-stair door (limit 45 m, sprinklered assumed)" (item 8). */
export const egressLine = (m: number, exit = 'an exit-stair door') => `${fmt(m, 1)} m to ${exit} (limit ${THRESHOLDS.egress_travel_m_sprinklered.value} m sprinklered, assumed; ${THRESHOLDS.egress_travel_m.value} m unsprinklered)${m > THRESHOLDS.egress_travel_m_sprinklered.value ? ' — over the limit' : ''}`;
/** Desks over the egress limit (owner decision 2026-10-20, item 8): a solid ring in the over colour; over the
 *  unsprinklered limit only, a dashed one. Returns the number ringed over the sprinklered limit. */
export function ringEgress(ctx: CanvasRenderingContext2D, v: View, rows: readonly { point: Pt; exit?: { m: number } | null }[]): number {
  const L45 = THRESHOLDS.egress_travel_m_sprinklered.value, L40 = THRESHOLDS.egress_travel_m.value;
  let n = 0;
  ctx.save();
  for (const r of rows) {
    if (!r.exit || r.exit.m <= L40) continue;
    const [x, y] = toScreen(v, r.point[0], r.point[1]), over = r.exit.m > L45;
    if (over) n++;
    ctx.beginPath(); ctx.arc(x, y, Math.max(7, 0.55 * v.scale), 0, 2 * Math.PI);
    ctx.setLineDash(over ? [] : [3, 2]); ctx.lineWidth = over ? 2.5 : 1.5; ctx.strokeStyle = OVER; ctx.stroke();
  }
  ctx.restore();
  return n;
}
/** "modelled lift wait 9.8 ± 0.4 s (all lifts, assumed interval)": the Q1 table's "Lift wait (mean)" field (R5-FIX9). */
export const liftWaitText = (m: DesignModel) => (m.metrics.lift_wait_mean_s ? `modelled lift wait ${formatMeanCI(m.metrics.lift_wait_mean_s, 's')} (all lifts, assumed interval)` : 'modelled lift wait: no boardings');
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
      const waits = els.reduce((s, e) => s + e.waits.mean, 0);
      if (waits > 0) lines.push(`${liftWaitText(m)}, not a plan result; ${fmt(waits, 0)} boardings ${aRun(m.config)} at this core`);
    }
    return { name: g.name, lines };
  }
  return null;
}
/** Q2 callout boxes (R4-FIX9c): the top 5 elements by time lost, in the right-hand gutter as on Flow, ordered by their
 *  anchors' screen y, with dashed elbow leaders; the rest on hover. Returns the boxes drawn (their hit areas, R5-FIX3). */
export const Q2_CALLOUTS = 5;
function gutterBoxes<T extends { x: number; y: number; lines: string[] }>(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string, items: T[], obstacles: readonly [number, number, number, number][]): { box: [number, number, number, number]; it: T }[] {
  const W = ctx.canvas.width / (ctx.getTransform().a || 1), H = ctx.canvas.height / (ctx.getTransform().d || 1);
  const b = plateBox(v, plan, level), drawn: { box: [number, number, number, number]; it: T }[] = [];
  const sizes = items.map((it) => { const w = Math.max(...it.lines.map((l, i) => { ctx.font = `${i ? 400 : 600} 11px ${FONT}`; return ctx.measureText(l).width; })) + 10; return { w: Math.min(w, 250), h: 14 * it.lines.length + 4 }; });
  const out = gutterLayout(items.map((it, i) => ({ x: it.x, y: it.y, ...sizes[i] })), [b.x0, b.y0, b.x1, b.y1], W, H, obstacles);
  items.forEach((it, i) => {
    const pb = out[i];
    if (!pb) return;
    const [x0, y0, x1, y1] = pb.box;
    leaderElbow(ctx, pb.side === 'r' ? x0 : x1, (y0 + y1) / 2, it.x, it.y, RAMPS.queueLoss[4]);
    ctx.fillStyle = 'rgba(252,252,251,0.95)'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeStyle = INK.axis; ctx.lineWidth = 1; ctx.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
    it.lines.forEach((l, k) => { ctx.font = `${k ? 400 : 600} 11px ${FONT}`; ctx.fillStyle = k ? INK.secondary : INK.primary; ctx.fillText(l, x0 + 5, y0 + 13 + 14 * k, x1 - x0 - 10); });
    designRects.push(pb.box);
    drawn.push({ box: pb.box, it });
  });
  return drawn;
}
/** Gutter layout (R3-FIX4d, one algorithm for Flow and Q2): a column right of the plate when there is room, else left;
 *  boxes in the order of their anchors' screen y, each moved down past the obstacles and the boxes above; a box that no
 *  longer fits is left to hover. */
export function gutterLayout(anchors: readonly { x: number; y: number; w: number; h: number }[], plate: readonly [number, number, number, number], W: number, H: number, taken: readonly (readonly [number, number, number, number])[]): ({ box: [number, number, number, number]; side: 'r' | 'l' } | null)[] {
  const wMax = Math.max(0, ...anchors.map((a) => a.w));
  const side: 'r' | 'l' = W - plate[2] - 16 >= wMax || W - plate[2] >= plate[0] ? 'r' : 'l';
  const x = side === 'r' ? Math.min(W - wMax - 6, plate[2] + 14) : Math.max(6, plate[0] - 14 - wMax);
  const order = anchors.map((_, i) => i).sort((i, j) => anchors[i].y - anchors[j].y);
  const out: ({ box: [number, number, number, number]; side: 'r' | 'l' } | null)[] = anchors.map(() => null);
  const used: [number, number, number, number][] = [];
  let floorY = 4;
  for (const i of order) {
    const a = anchors[i], bx = side === 'r' ? x : x + wMax - a.w;
    let y = Math.max(floorY, a.y - a.h / 2);
    for (let k = 0; k < 60; k++) {
      const r: [number, number, number, number] = [bx, y, bx + a.w, y + a.h];
      const hit = [...taken, ...used].find(([p, q, s2, t]) => r[0] < s2 && r[2] > p && r[1] < t && r[3] > q);
      if (!hit) break;
      y = hit[3] + 4;
    }
    if (y + a.h > H - 4) continue;
    const box: [number, number, number, number] = [bx, y, bx + a.w, y + a.h];
    used.push(box); out[i] = { box, side };
    floorY = y + a.h + 4;
  }
  return out;
}

/** Radius [px] of a Q2 element circle for its time lost [person-seconds]: one area scale for every element, a lift bank
 *  included, so the largest circle is the largest number (R5-FIX1b): area ∝ time lost, the plan's worst element `top`
 *  at Q2_R_MAX px (a 4 px floor keeps the smallest visible). The legend's size key draws the same function. */
export const Q2_R_MAX = 30;
export const q2Radius = (ps: number, top: number) => Math.max(4, Q2_R_MAX * Math.sqrt(Math.max(0, ps) / Math.max(1e-9, top)));
/** A lift bank shows a bar per car inside its circle from this zoom up [px per m] (R5-FIX1b). */
export const Q2_BARS_PX_PER_M = 30;
const cap1 = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Q2 (R5-FIX1b): one circle per design element (a lift bank is one element, its cars summed), area on one scale, colour
 *  = mean longest queue; a bank's bars per car inside its circle when zoomed in. The top Q2_CALLOUTS get a gutter box;
 *  every circle and every box is a hit (a box opens the element popover with a halo on its circle, R5-FIX3). */
export function drawCirculation(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, per: string, clock: (t: number) => string, obstacles: readonly [number, number, number, number][] = []): Hit[] {
  const hits: Hit[] = drawHeld(ctx, v, m, level, per);
  const els = designElements(m).filter((e) => e.delay.mean > 0 && e.members.some((x) => x.at.some((a) => a.level === level)));
  // One scale for the plan: the worst element (all levels) at the largest circle.
  const top = designElements(m)[0]?.delay.mean ?? 1;
  const callouts: { x: number; y: number; lines: string[]; delay: number; pop: string[]; key: string }[] = [];
  for (const e of els) {
    const bank = e.members.length > 1;
    const p = e.level === level ? e.point : e.members[0].at.find((a) => a.level === level)!.point;
    const [x, y] = toScreen(v, p[0], p[1]), r = q2Radius(e.delay.mean, top);
    const mq = Math.max(...e.members.map((x2) => x2.max_queue.mean));
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.globalAlpha = 0.45; ctx.fillStyle = rgb(rampAt(RAMPS.queueLoss, Math.min(1, mq / 5))); ctx.fill(); ctx.globalAlpha = 1;
    ctx.lineWidth = 2; ctx.strokeStyle = RAMPS.queueLoss[4]; ctx.stroke();
    if (bank && v.scale >= Q2_BARS_PX_PER_M) {
      // Bars per car inside the circle, heights ∝ each car's share of the largest car.
      const n = e.members.length, H = r * 1.1, bw = Math.max(3, Math.min(7, (1.4 * r) / n - 2)), gap = 2, W = n * (bw + gap) - gap, top = Math.max(1, ...e.members.map((x2) => x2.delay.mean));
      e.members.forEach((x2, k) => { const h = Math.max(2, (H * x2.delay.mean) / top); ctx.fillStyle = rgb(rampAt(RAMPS.queueLoss, 0.35 + 0.65 * Math.min(1, x2.max_queue.mean / 5))); ctx.fillRect(x - W / 2 + k * (bw + gap), y + H / 2 - h, bw, h); });
      ctx.strokeStyle = INK.primary; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - W / 2 - 1, y + H / 2 + 0.5); ctx.lineTo(x + W / 2 + 1, y + H / 2 + 0.5); ctx.stroke();
    }
    const longest = e.members.reduce((b, x2) => (x2.worst_queue > b.worst_queue ? x2 : b), e.members[0]);
    // The same rounding as the finding card and the Answer (formatMeanCI, R5-FIX1b): 1690, never 1688.
    const lines = [`${cap1(e.name)}${bank ? ` · ${e.members.length} cars` : ''}`, `${formatMeanCI(e.delay, PS)} lost ${per}`, `longest queue ${e.worst_queue}${Number.isFinite(e.worst_queue_t) ? ` at ${clock(e.worst_queue_t)}` : ''}${bank ? ` (${carName(m.plan, longest.id)})` : ''}`];
    const waits = e.members.reduce((s, x2) => s + x2.waits.mean, 0), w0 = e.members[0].width_m;
    const pop = [...lines, `${fmt(waits, 1)} waits ${aRun(m.config)}`, ...(!bank && w0 ? [`clear width ${fmt(w0, 2)} m`] : []), ...(bank ? e.members.map((x2) => `${carName(m.plan, x2.id)}: ${formatMeanCI(x2.delay, PS)} lost ${per}`) : [])];
    callouts.push({ x, y, lines, delay: e.delay.mean, pop, key: e.id });
    hits.push({ x, y, r: Math.max(8, r), text: lines.join(' · '), kind: 'element', key: e.id, lines: pop });
  }
  // Only the top Q2_CALLOUTS by time lost get a box, in the gutter (R4-FIX9c); every glyph keeps its hover / click; a
  // box is hit-tested like the Flow callouts and opens its element with a halo on the circle (R5-FIX3).
  const W = ctx.canvas.width / (ctx.getTransform().a || 1), H = ctx.canvas.height / (ctx.getTransform().d || 1);
  for (const { box, it } of gutterBoxes(ctx, v, m.plan, level, callouts.sort((a, b) => b.delay - a.delay).slice(0, Q2_CALLOUTS), [...obstacles, [0, H - 56, 300, H], [W - 170, 0, W, 40]]))
    hits.push({ x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, r: Math.max(10, (box[3] - box[1]) / 2), box, text: it.lines.join(' · '), kind: 'element', key: it.key, lines: it.pop, halo: [it.x, it.y] });
  return hits;
}

/** Q3: desks tinted by the room of the tag nearest to them and dotted by walk time (no rays); rooms of the tag outlined.
 *  Catchments are greys with the room's letter (R4-FIX3); with more than MAX_TINTED rooms (meeting rooms) they are not
 *  tinted, the rooms are outlined and named instead. The capacity callout is drawn separately, last. A room kind without
 *  walk data (private offices, set by a finding click) is outlined only (R5-FIX2). Returns the desk-dot hits (R5-FIX3). */
export function drawAmenity(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, tag: string, scale?: WalkScale): Hit[] {
  const a = m.static.amenity.find((x) => x.tag === tag);
  if (!a) {
    for (const room of m.plan.rooms.filter((r) => r.tag === tag && r.level === level)) {
      ctx.beginPath();
      room.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.closePath(); ctx.lineWidth = 2.5; ctx.strokeStyle = INK.secondary; ctx.stroke();
    }
    return [];
  }
  const sc = scale ?? walkScale(walkValues(m, 3, tag));
  const sorted = walkValues(m, 3, tag).sort((x, y) => x - y), hits: Hit[] = [];
  const rooms = m.plan.rooms.filter((r) => r.tag === tag), tinted = rooms.length <= MAX_TINTED;
  const colour = new Map(rooms.map((r, i) => [r.id, CATCH[i % CATCH.length]])), letter = new Map(rooms.map((r, i) => [r.id, catchLetter(i)]));
  if (tinted) for (const r of a.rows.filter((x) => x.level === level && x.trip)) tint(ctx, v, r.point, colour.get(r.trip!.ref) ?? INK.muted, 0.45);
  for (const room of rooms.filter((r) => r.level === level)) {
    ctx.beginPath();
    room.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath(); ctx.lineWidth = 2.5; ctx.strokeStyle = INK.secondary; ctx.stroke();
    if (tinted) { const ps = room.polygon.map((p) => toScreen(v, p[0], p[1])); letterDisc(ctx, Math.min(...ps.map((p) => p[0])) + 9, Math.min(...ps.map((p) => p[1])) + 9, letter.get(room.id)!); }
  }
  for (const r of a.rows.filter((x) => x.level === level)) {
    const [x, y, rr] = marker(ctx, v, r.point, r.trip ? walkColour(sc, r.trip.s) : WHITE, r.trip ? `${fmt(r.trip.s, 0)} s${r.trip.levels ? ' ↕' : ''}` : 'none');
    const lines = deskDotLines(m.plan, r.anchor, r.trip, r.trip ? roomName(m.plan, r.trip.ref) : `a ${amenityLabel(tag)}`, sorted);
    hits.push({ x, y, r: Math.max(5, rr + 1), text: `${lines[0]}: ${lines.slice(1).join('; ')}`, kind: 'mark', lines });
  }
  return hits;
}

/** Q3 room-capacity callouts, drawn after the pins at the room's edge with a white halo. A callout never covers a pin
 *  (R4-FIX9c): below the room, else above it, else beside it, whichever keeps clear of the pin heads `avoid`. */
export function drawAmenityCallouts(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, tag: string, avoid: readonly [number, number, number, number][] = []) {
  const taken: [number, number, number, number][] = [...avoid];
  for (const room of m.plan.rooms.filter((r) => r.tag === tag && r.level === level)) {
    const c = m.crowd.find((x) => x.room === room.id);
    if (!c) continue;
    const pts = room.polygon.map((p) => toScreen(v, p[0], p[1]));
    const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0])), yt = Math.min(...pts.map((p) => p[1])), yb = Math.max(...pts.map((p) => p[1]));
    const over = seatedTag(c.tag) && c.capacity > 0 && c.peak.mean > c.capacity;
    const lines = [displayName(room), `peak ${formatMeanCI(c.peak, 'people')} / capacity ${c.capacity}${c.capacity > 0 ? ` (${fmt((100 * c.peak.mean) / c.capacity, 0)} %)` : ''}${over ? ' ⚠ over' : ''}`];
    const w = Math.max(...lines.map((l, i) => { ctx.font = `${i ? 400 : 600} 12px ${FONT}`; return ctx.measureText(l).width; })) + 12, h = 16 * lines.length + 6;
    // Inside the canvas (R5-FIX10: never clipped at an edge), clear of the pins, room labels and lift ids.
    const W = ctx.canvas.width / (ctx.getTransform().a || 1), H = ctx.canvas.height / (ctx.getTransform().d || 1);
    const cx = Math.max(4, Math.min(W - w - 4, (x0 + x1) / 2 - w / 2)), my = (yt + yb) / 2 - h / 2;
    const cands: [number, number][] = [[cx, yb + 6], [cx, yt - h - 6], [x1 + 8, my], [x0 - w - 8, my], [cx, yb + 6 + h + 4], [cx, yt - 2 * h - 10], [cx, my]];
    const inside = (x: number, y: number) => x >= 4 && y >= 4 && x + w <= W - 4 && y + h <= H - 30;
    const clear = (x: number, y: number) => !taken.some(([a, b, cc, d]) => x < cc && x + w > a && y < d && y + h > b);
    const [x, y] = cands.find(([px, py]) => inside(px, py) && clear(px, py)) ?? cands.find(([px, py]) => inside(px, py)) ?? cands[0];
    taken.push([x, y, x + w, y + h]); designRects.push([x, y, x + w, y + h]);
    ctx.save();
    ctx.shadowColor = 'rgba(252,252,251,1)'; ctx.shadowBlur = 8;
    ctx.fillStyle = 'rgba(252,252,251,0.98)'; ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
    ctx.restore();
    ctx.strokeStyle = over ? OVER : INK.secondary; ctx.lineWidth = over ? 2 : 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    lines.forEach((l, i) => { ctx.font = `${i ? 400 : 600} 12px ${FONT}`; ctx.fillStyle = INK.primary; ctx.fillText(l, x + 6, y + 15 + 16 * i); });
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
 *  non-WC cells. WC rooms are hatched and their cells left out unless `showWc` (R3-FIX7). One encounter ramp for both
 *  kinds (R4-FIX3); the value prints white on a dark fill. Returns the top used; every square drawn is pushed to `hits`
 *  (R5-FIX3: "This 1 m spot: 21 encounters a day (planned 3, chance 18)"). */
export function drawEncounters(ctx: CanvasRenderingContext2D, v: View, m: DesignModel, level: string, kinds: 'pc' | 'co', max?: number, showWc = false, hits?: Hit[]): number {
  const wc = wcCells(m);
  const cells = m.enc.filter((c) => c.level === level && encVal(c, kinds) > 0 && (showWc || !wc.has(c)));
  const top = max ?? encScaleTop(m, kinds);
  if (!showWc) hatchWcs(ctx, v, m.plan, level);
  if (!(top > 0)) return 0;
  for (const c of cells) {
    const val = encVal(c, kinds), u = Math.min(1, val / top);
    const [x, y] = toScreen(v, c.x0, c.y0 + ENC_CELL_M), s = ENC_CELL_M * v.scale, fill = rgb(rampAt(RAMPS.encounters, 0.35 + 0.65 * Math.sqrt(u))); // UX loop 1 (R11a): the faintest squares start darker
    ctx.fillStyle = fill; ctx.fillRect(x, y, s, s);
    ctx.strokeStyle = 'rgba(11,11,11,0.25)'; ctx.lineWidth = 0.5; ctx.strokeRect(x, y, s, s);
    if (v.scale >= 22) { ctx.font = `600 10px ${FONT}`; ctx.fillStyle = luminance(fill) < 0.4 ? WHITE : INK.primary; ctx.textAlign = 'center'; ctx.fillText(fmt(val, 1), x + s / 2, y + s / 2 + 3); ctx.textAlign = 'left'; }
    if (hits) { const lines = encCellLines(m, c, kinds); hits.push({ x: x + s / 2, y: y + s / 2, r: Math.max(3, s / 2), box: [x, y, x + s, y + s], text: lines.join(' · '), kind: 'mark', lines }); }
  }
  return top;
}
/** Popover of a Q4 square (R5-FIX3), in the kinds drawn. */
export function encCellLines(m: DesignModel, c: DesignModel['enc'][number], kinds: 'pc' | 'co'): string[] {
  const room = m.plan.rooms.find((r) => r.level === c.level && inPolyPt(r.polygon, c.x0 + ENC_CELL_M / 2, c.y0 + ENC_CELL_M / 2));
  const per = aRun(m.config), n = m.n > 1 ? ` (mean of ${m.n} seeds)` : '';
  const head = kinds === 'pc' ? `This 1 m spot: ${fmt(c.planned + c.chance, 1)} encounters ${per} (planned ${fmt(c.planned, 1)}, chance ${fmt(c.chance, 1)})` : `This 1 m spot: ${fmt(c.copresence, 1)} sitting-near encounters ${per}`;
  return [head, `${room ? roomName(m.plan, room.id) : levelName(m.plan, c.level)}${n}`];
}
function inPolyPt(p: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}

/** What a hit is (R2F1): a finding pin, a "+N" pin cluster, a door callout, a Q2 element circle or callout, a Q1 core
 *  box, a drawn data mark (R5-FIX3: a desk dot, a Q4 square, a flow-line segment). */
export type HitKind = 'pin' | 'cluster' | 'door' | 'element' | 'core' | 'mark';
/** Screen hit area of something drawn on the plan with its hover text (pins, door labels, rooms) and its click payload:
 *  finding ids (pin, cluster), the cluster key (fan-out toggle), popover lines (door, element: title first). */
export interface Hit {
  x: number; y: number; r: number; text: string; kind?: HitKind; ids?: string[]; key?: string; lines?: string[];
  /** Rectangular hit area (callout boxes, Q4 squares); else the circle x, y, r. */ box?: [number, number, number, number];
  /** A segment hit area (a flow-line leg): within r of the segment (R5-FIX3). */ seg?: [number, number, number, number];
  /** Screen point to ring when the popover opens (a Q2 gutter callout's circle, R5-FIX3). */ halo?: [number, number];
}
/** Pins nearer than this on screen are one count badge [px] (kept for callers; heads that would overlap cluster too). */
export const PIN_CLUSTER_PX = 14;
/** Pin heads closer than this horizontally and PIN_HEAD_H vertically overlap, so their pins share one chip (R5-FIX10:
 *  overlapping Q3 pins cluster into "Q3-2 +1" as on Q1 and Q4) [px]. */
export const PIN_HEAD_W = 42, PIN_HEAD_H = 20;

/** Pin heads sit off the point they mark (R3-FIX7): PIN_DX right and PIN_DY up, joined by a leader, so the data cell
 *  under a pin stays visible. */
export const PIN_DX = 12, PIN_DY = -22;
export const pinHead = (x: number, y: number): [number, number] => [x + PIN_DX, y + PIN_DY];

/** A drawn "+N" pin cluster (R3-FIX1c): the legend line is generated from it. `label` is the lead pin's label ("Q1-2" on a
 *  question tab, "#5" by rank); `lead` its overall rank; `key` the fan-out key (the legend button fans it out, R5-FIX3). */
export interface DrawnCluster { lead: number | undefined; more: number; ids: string[]; label?: string; key: string }
/** Clusters drawn by the last drawPins call. */
export const drawnClusters: DrawnCluster[] = [];
/** Screen boxes of the pin heads of the last drawPins call (Q3 callouts keep clear of them, R4-FIX9c). */
export const pinRects: [number, number, number, number][] = [];
/** Tooltip and legend words of a "+N" chip (R5-FIX3). */
export const chipWords = (more: number) => `+${more} more pin${more === 1 ? '' : 's'} here (click to fan out)`;

/**
 * Finding pins (P6 review round 1, V3): the active question's pins at full weight; other questions' pins as grey hollow
 * rings without a label and without a hit area (R3-FIX2a); the selected one ringed. On a question tab a pin reads "Q1-2"
 * (numbered within the question, R4-FIX2b); with every question shown it reads its overall rank "#9". Pins whose heads
 * would overlap share one chip ("Q1-2 +3"), fanned out after a click on the chip (or its legend line) until the next click
 * (R3-FIX1c; R5-FIX3: no fan-out on hover, so the chip stays under the cursor; on a question tab the other questions'
 * pins never join a chip). Heads sit PIN_DX / PIN_DY off the marked point with a leader. Returns the hits.
 */
export function drawPins(ctx: CanvasRenderingContext2D, v: View, fs: readonly Finding[], level: string, selected: string | null, q: number | null = null, _hover: readonly [number, number] | null = null, expanded: ReadonlySet<string> = new Set(), annotation: string = SELECTION): Hit[] {
  drawnClusters.length = 0; pinRects.length = 0;
  const byQ = q !== null;
  const lab = (f: Finding) => f.pinText ?? pinLabel(f, byQ);
  const pins = fs.filter((f) => f.pin && f.pin.level === level).map((f) => ({ f, p: toScreen(v, f.pin!.point[0], f.pin!.point[1]), active: q === null || f.q === q || f.id === selected }));
  // Greedy clusters by rank order (fs is sorted by rank); active and inactive pins never share a chip.
  const clusters: { x: number; y: number; m: typeof pins }[] = [];
  for (const pn of pins) {
    const c = clusters.find((k) => k.m[0].active === pn.active && (Math.hypot(k.x - pn.p[0], k.y - pn.p[1]) < PIN_CLUSTER_PX || (Math.abs(k.x - pn.p[0]) < PIN_HEAD_W && Math.abs(k.y - pn.p[1]) < PIN_HEAD_H)));
    if (c) c.m.push(pn); else clusters.push({ x: pn.p[0], y: pn.p[1], m: [pn] });
  }
  const hits: Hit[] = [];
  const grey = 'rgba(137,135,129,0.55)';
  /** Leader from the marked point (a 2 px gap left at the point) to the head. */
  const leader = (ax: number, ay: number, x: number, y: number, w: number, col: string) => {
    const dx = x - ax, dy = y - ay, l = Math.hypot(dx, dy) || 1;
    ctx.beginPath(); ctx.moveTo(ax + (dx / l) * 2, ay + (dy / l) * 2); ctx.lineTo(x, y); ctx.lineWidth = w; ctx.strokeStyle = col; ctx.stroke();
    ctx.beginPath(); ctx.arc(ax, ay, 1.8, 0, 2 * Math.PI); ctx.fillStyle = col; ctx.fill();
  };
  const one = (x: number, y: number, ax: number, ay: number, pn: (typeof pins)[number], forceActive = false) => {
    const on = pn.f.id === selected, col = on ? annotation : INK.primary, active = pn.active || forceActive;
    if (active) {
      leader(ax, ay, x, y, 1.5, col);
      const t = lab(pn.f);
      ctx.font = `700 11px ${FONT}`;
      const w = Math.max(18, ctx.measureText(t).width + 10), h = on ? 20 : 18;
      ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2); ctx.fillStyle = col; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = WHITE; ctx.stroke();
      ctx.fillStyle = WHITE; ctx.textAlign = 'center'; ctx.fillText(t, x, y + 4); ctx.textAlign = 'left';
      pinRects.push([x - w / 2 - 2, y - h / 2 - 2, x + w / 2 + 2, y + h / 2 + 2]);
      hits.push({ x, y, r: Math.max(11, w / 2), text: `${t}${byQ ? ` (overall #${pn.f.rank})` : ` Q${pn.f.q}`} · ${pn.f.text}`, kind: 'pin', ids: [pn.f.id] });
    } else {
      leader(ax, ay, x, y, 1, grey);
      ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * Math.PI); ctx.lineWidth = 2; ctx.strokeStyle = grey; ctx.stroke();
    }
    if (on) { ctx.beginPath(); ctx.arc(ax, ay, 18, 0, 2 * Math.PI); ctx.lineWidth = 2; ctx.strokeStyle = annotation; ctx.stroke(); }
  };
  for (const c of clusters) {
    const [hx, hy] = pinHead(c.x, c.y);
    if (c.m.length === 1) { one(hx, hy, c.x, c.y, c.m[0]); continue; }
    const key = c.m[0].f.id;
    const act = c.m.filter((pn) => pn.active), lead = act[0] ?? c.m[0], more = c.m.length - 1;
    // Fanned out after a click on its chip (or its legend line) until the next click (R2F1, R5-FIX3).
    if (expanded.has(key)) {
      const gap = 34;
      c.m.forEach((pn, k) => one(hx + k * gap, hy - 6, pn.p[0], pn.p[1], pn, act.length > 0));
      continue;
    }
    if (act.length) drawnClusters.push({ lead: lead.f.rank, more, ids: c.m.map((pn) => pn.f.id), label: lab(lead.f), key });
    const label = act.length ? `${lab(lead.f)} +${more}` : `+${c.m.length}`;
    ctx.font = `700 11px ${FONT}`;
    const w = ctx.measureText(label).width + 12, x = hx - 8, y = hy - 9;
    leader(c.x, c.y, x + 8, y + 18, act.length ? 1.5 : 1, act.length ? INK.primary : grey);
    ctx.beginPath(); ctx.roundRect(x, y, w, 18, 9);
    if (act.length) { ctx.fillStyle = INK.primary; ctx.fill(); ctx.fillStyle = WHITE; } else { ctx.fillStyle = 'rgba(252,252,251,0.9)'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(137,135,129,0.7)'; ctx.stroke(); ctx.fillStyle = INK.muted; }
    ctx.textAlign = 'center'; ctx.fillText(label, x + w / 2, y + 13); ctx.textAlign = 'left';
    pinRects.push([x - 2, y - 2, x + w + 2, y + 20]);
    if (c.m.some((pn) => pn.f.id === selected)) { ctx.beginPath(); ctx.arc(c.x, c.y, 18, 0, 2 * Math.PI); ctx.lineWidth = 2; ctx.strokeStyle = annotation; ctx.stroke(); }
    // Only a chip with a pin of this question is clickable (R3-FIX2a); its tooltip says what a click does (R5-FIX3).
    if (act.length) hits.push({ x: x + w / 2, y: y + 9, r: Math.max(12, w / 2), box: [x - 2, y - 2, x + w + 2, y + 20], text: `${label}: ${chipWords(more)}\n${c.m.map((pn) => `${lab(pn.f)} · ${pn.f.text}`).join('\n')}`, kind: 'cluster', key, ids: c.m.map((pn) => pn.f.id) });
  }
  return hits;
}

/** Legend line of the first "+N" cluster drawn (R3-FIX1c; R5-FIX3 "+2 more pins here (click to fan out)", a button that
 *  fans it out), or '' when none is drawn on this tab and plan. */
export function clusterHint(cs: readonly DrawnCluster[]): string {
  const c = cs[0];
  if (!c) return '';
  const l = c.label ?? `#${c.lead ?? '–'}`;
  return `${l} +${c.more}: ${chipWords(c.more)}`;
}

/** The nearest standard drawing scale of a view, for the PNG export only (R4-FIX8b): "1:200" or "1:500" at 96 dpi. */
export function standardScale(pxPerM: number): string {
  const ratio = 96 / 0.0254 / pxPerM;
  return `1:${[50, 100, 200, 500, 1000].reduce((b, s) => (Math.abs(Math.log(s / ratio)) < Math.abs(Math.log(b / ratio)) ? s : b), 200)}`;
}

/** Scale bar (R4-FIX8b): a 0–L/2–L bar in whole metres (0–5–10 m at the usual zoom), alternate black / white segments,
 *  bottom-left; no "1 : n at 96 dpi" on screen (the PNG gets the nearest standard scale). True north is not set, so no
 *  arrow: a small grey "N not set" chip beside the bar. `bottom` lifts it over a title strip. */
export function drawScaleBar(ctx: CanvasRenderingContext2D, v: View, width: number, height: number, bottom = 0, northChip = false) {
  const target = width / 4.5 / v.scale, steps = [2, 4, 10, 20, 40, 100, 200];
  const L = steps.reduce((b, s) => (s <= target ? s : b), steps[0]), px = L * v.scale, x = 14, y = height - 14 - bottom;
  ctx.font = `600 10px ${FONT}`;
  const tw = ctx.measureText(`${L} m`).width;
  ctx.fillStyle = 'rgba(252,252,251,0.9)'; ctx.fillRect(x - 6, y - 20, px + tw + 96, 30);
  // Two halves, each split again: black / white alternating, ink outline.
  ctx.strokeStyle = INK.primary; ctx.lineWidth = 1;
  for (let k = 0; k < 4; k++) { ctx.fillStyle = k % 2 ? WHITE : INK.primary; ctx.fillRect(x + (k * px) / 4, y - 4, px / 4, 4); }
  ctx.strokeRect(x + 0.5, y - 4.5, px, 4);
  ctx.fillStyle = INK.primary; ctx.textAlign = 'center';
  for (const [t, at] of [['0', 0], [String(L / 2), px / 2], [`${L} m`, px]] as const) ctx.fillText(t, x + at, y - 8);
  ctx.textAlign = 'left';
  // "N not set" chip (R4-FIX8b): off by default since UX loop 1 (R10a: hide it while north is not set, so every PNG
  // stops carrying it); `northChip` brings it back.
  if (!northChip) return;
  const cx = x + px + tw / 2 + 14;
  ctx.font = `10px ${FONT}`;
  const cw = ctx.measureText('N not set').width + 10;
  ctx.beginPath(); ctx.roundRect(cx, y - 13, cw, 14, 7); ctx.fillStyle = PLAN.hatchFill; ctx.fill(); ctx.strokeStyle = INK.axis; ctx.stroke();
  ctx.fillStyle = INK.muted; ctx.fillText('N not set', cx + 5, y - 3);
}
