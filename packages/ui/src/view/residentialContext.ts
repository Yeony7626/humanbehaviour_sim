// Residential (not simulated): the one drawing standard of spec §11.8 W11 "Drawing" (WB42, A; owner 2026-11-05/06), used by
// every view — the 2D plan, Movement and the heat / flow / gaze layers (all through layers/plan.ts `drawPlan`), A/B, and the
// 3D floor drape and stack (view3d/model.ts). The context elements are read from the opened plan's
// `native_source.residential_context` (the review's drawing record; no model code reads it). A context level gets no floor
// button; the Plan tab shows one note line naming those levels.
import type { Plan, Pt } from '@behavior-sim/sim-core';
import { PLAN } from './theme';
import { levelShort } from './floors';
import { contextMembers, contextOpenToBelow, contextRegistry as registry, registerUpperVolumes, openToBelow, type ContextRecord } from './contextRegistry';
import { edgeDist, inPoly, labelAnchor } from './anchor';
import { toScreen, type View } from './transform';
import { fitRoomText, roomNumber, type LabelRect } from './labelFit';

export const CONTEXT_LABEL = 'Residential (not simulated)';

/** The one hatch style (WB42): 45°, the plan's pencil colour at 25 %, 6 px spacing. Every view draws with this object. */
export const CONTEXT_STYLE = Object.freeze({ angle_deg: 45, spacing_px: 6, opacity: 0.25, colour: PLAN.label, label: CONTEXT_LABEL });
export type ContextStyle = typeof CONTEXT_STYLE;

/** The style object a view draws context with: the same object in the 2D plan, Movement and 3D. */
export function contextStyleOf(_view: 'plan' | 'movement' | 'heat' | 'flow' | 'gaze' | 'ab' | '3d'): ContextStyle {
  return CONTEXT_STYLE;
}

type Opened = { rawPlan: unknown; plan?: Plan };

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** The drawing record of a stated plan (raw plan.json), or undefined. */
export function contextRecord(raw: unknown): ContextRecord | undefined {
  if (!isRecord(raw) || !isRecord(raw.native_source)) return undefined;
  const c = raw.native_source.residential_context;
  if (!isRecord(c) || !Array.isArray(c.rooms) || !Array.isArray(c.levels)) return undefined;
  return c as unknown as ContextRecord;
}

// Loaded plans drop `native_source`, so the views find a plan's record by its id (registered where the stated file opens).
/** Register the drawing record of an opened stated plan for the views (no-op when it has none). */
export function registerContext(raw: unknown): void {
  if (!isRecord(raw) || typeof raw.id !== 'string') return;
  registerUpperVolumes(raw); // open to below (owner 2026-11-06): drawing only, also for plans with no residential context
  const record = contextRecord(raw);
  if (!record) { registry.delete(raw.id); return; }
  registry.set(raw.id, { record, levels: (Array.isArray(raw.levels) ? raw.levels : []) as Plan['levels'] });
}
/** The registered record of a loaded plan (by plan id), or undefined. */
export function contextOfPlan(plan: Pick<Plan, 'id'>): ContextRecord | undefined {
  return registry.get(plan.id)?.record;
}

const levelsOf = (o: Opened): { id: string; name?: string }[] => {
  const raw = o.rawPlan as { levels?: { id: string; name?: string }[] } | undefined;
  return o.plan?.levels ?? raw?.levels ?? [];
};

/** Level ids that get a floor button: every level except the context levels (WB36). */
export function contextFloors(o: Opened): string[] {
  const ctx = new Set(contextRecord(o.rawPlan)?.levels ?? []);
  return levelsOf(o).map((l) => l.id).filter((id) => !ctx.has(id));
}
/** Whether a level is a context level of this plan (no floor button, no findings). */
export function isContextLevel(plan: Pick<Plan, 'id'>, level: string): boolean {
  return !!contextOfPlan(plan)?.levels.includes(level);
}

/** The Plan tab note under the floor buttons: "Residential (not simulated): ‹level names›", or '' when none. */
export function contextNote(o: Opened): string {
  const ctx = contextRecord(o.rawPlan)?.levels ?? [];
  if (!ctx.length) return '';
  const names = levelsOf(o).filter((l) => ctx.includes(l.id)).map((l) => levelShort(l.name, l.id));
  return `${CONTEXT_LABEL}: ${names.join(', ')}`;
}
/** The same note for a loaded plan (by its registered record). */
export function contextNoteOfPlan(plan: Plan): string {
  const r = registry.get(plan.id);
  return r ? contextNote({ rawPlan: { native_source: { residential_context: r.record }, levels: r.levels }, plan }) : '';
}

const segDist = (p: Pt, a: Pt, b: Pt) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
/** Two outlines touch: a vertex of one lies on (within 5 cm of) an edge of the other. */
const touches = (a: Pt[], b: Pt[]) => {
  const near = (ps: Pt[], qs: Pt[]) => ps.some((p) => qs.some((q, k) => segDist(p, q, qs[(k + 1) % qs.length]) <= 0.05));
  return near(a, b) || near(b, a);
};
const areaOf = (p: Pt[]) => Math.abs(p.reduce((s, q, k) => { const r = p[(k + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
/**
 * Label point of a contiguous context area (owner 2026-11-06, Snowdon L2 / L3: the vertex average of the largest room fell
 * under kept office walls): the sampled point inside the area farthest from the walls of the context room holding it and
 * of the kept rooms (a pole of inaccessibility), never inside a kept room; the largest room's `labelAnchor` when no
 * sample qualifies.
 */
function areaAnchor(polys: Pt[][], kept: readonly Pt[][], fallback: Pt[]): Pt {
  const all = polys.flat(), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), N = 32;
  const near = kept.filter((k) => k.some((p) => p[0] >= x0 - 5 && p[0] <= x1 + 5 && p[1] >= y0 - 5 && p[1] <= y1 + 5));
  let best: Pt | null = null, bd = 0;
  for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) {
    const x = x0 + ((x1 - x0) * i) / N, y = y0 + ((y1 - y0) * j) / N;
    const home = polys.find((p) => inPoly(p, x, y));
    if (!home || near.some((k) => inPoly(k, x, y))) continue;
    const d = Math.min(edgeDist(home, x, y), ...near.map((k) => edgeDist(k, x, y)));
    if (d > bd) { bd = d; best = [x, y]; }
  }
  return best ?? labelAnchor(fallback);
}

export interface ContextDrawList {
  rooms: { id: string; polygon: Pt[]; style: ContextStyle }[];
  doors: { id: string; segment: [Pt, Pt]; style: ContextStyle }[];
  /** One label per contiguous context area (touching outlines) on the level, at a point well inside it (`areaAnchor`). */
  labels: { text: string; at: Pt; rooms: string[] }[];
}
function drawListOf(record: ContextRecord | undefined, level: string, kept: readonly Pt[][] = []): ContextDrawList {
  const rooms = (record?.rooms ?? []).filter((r) => r.level === level);
  const parent = rooms.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) if (touches(rooms[i].polygon, rooms[j].polygon)) parent[find(i)] = find(j);
  const areas = new Map<number, number[]>();
  rooms.forEach((_, i) => areas.set(find(i), [...(areas.get(find(i)) ?? []), i]));
  const labels = [...areas.values()].map((ix) => {
    const big = ix.reduce((m, i) => (areaOf(rooms[i].polygon) > areaOf(rooms[m].polygon) ? i : m), ix[0]);
    return { text: CONTEXT_LABEL, at: areaAnchor(ix.map((i) => rooms[i].polygon), kept, rooms[big].polygon), rooms: ix.map((i) => rooms[i].id) };
  });
  return {
    rooms: rooms.map((r) => ({ id: r.id, polygon: r.polygon, style: CONTEXT_STYLE })),
    doors: (record?.doors ?? []).filter((d) => d.level === level).map((d) => ({ id: d.id, segment: d.segment, style: CONTEXT_STYLE })),
    labels,
  };
}
/** The context draw list of one level of an opened plan: each context room once, one style, one label per area. */
export function contextDrawList(o: Opened, level: string): ContextDrawList {
  return drawListOf(contextRecord(o.rawPlan), level, keptOutlines(o.plan, level));
}

/**
 * Draw the context of a level on a 2D canvas (called from `drawPlan`, so every tab draws it): the 45° hatch in the pencil
 * colour at 25 % under a thin outline, doors as plain plan door lines (no arrow), one label per contiguous area. A floor plan
 * that relabels split levels to its first member (`floorsOf`) also draws its members' context.
 */
export function drawContext(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string, labels = true): void {
  const reg = registry.get(plan.id);
  if (!reg) return;
  const members = contextMembers(plan, level);
  const S = contextStyleOf('plan');
  const kept = keptOutlines(plan, level);
  const voids = contextOpenToBelow(plan); // context sections on another floor than their base: hatch + open-to-below symbol
  for (const m of members) {
    const dl = drawListOf(reg.record, m, kept);
    if (!dl.rooms.length && !dl.doors.length) continue;
    ctx.save();
    for (const r of dl.rooms) {
      const path = new Path2D();
      r.polygon.forEach((p, k) => { const [x, y] = toScreen(v, p[0], p[1]); if (k) path.lineTo(x, y); else path.moveTo(x, y); });
      path.closePath();
      ctx.save(); ctx.clip(path);
      const xs = r.polygon.map((p) => toScreen(v, p[0], p[1]));
      const x0 = Math.min(...xs.map((p) => p[0])), x1 = Math.max(...xs.map((p) => p[0])), y0 = Math.min(...xs.map((p) => p[1])), y1 = Math.max(...xs.map((p) => p[1]));
      ctx.globalAlpha = S.opacity; ctx.strokeStyle = S.colour; ctx.lineWidth = 0.75; ctx.beginPath();
      for (let k = x0 - (y1 - y0); k < x1; k += S.spacing_px) { ctx.moveTo(k, y1); ctx.lineTo(k + (y1 - y0), y0); } // 45°
      ctx.stroke(); ctx.restore();
      if (voids.has(r.id)) continue; // its outline is the void symbol's dashed line, drawn below over the hatch
      ctx.globalAlpha = Math.min(1, S.opacity * 2); ctx.strokeStyle = S.colour; ctx.lineWidth = 0.75; ctx.stroke(path);
    }
    for (const r of dl.rooms) if (voids.has(r.id)) drawVoidSymbol(ctx, v, r.polygon, labels, dl.labels.filter((l) => l.rooms.includes(r.id)));
    ctx.globalAlpha = Math.min(1, S.opacity * 2); ctx.strokeStyle = S.colour; ctx.lineWidth = 1;
    for (const d of dl.doors) {
      const [a, b] = [toScreen(v, d.segment[0][0], d.segment[0][1]), toScreen(v, d.segment[1][0], d.segment[1][1])];
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    if (labels) {
      ctx.globalAlpha = 0.8; ctx.fillStyle = S.colour; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      // Each context room's own label (owner 2026-11-06, every room labelled), light, scaled to fit, else its number.
      const taken: LabelRect[] = [];
      for (const r of dl.rooms) {
        const label = (reg.record.rooms.find((x) => x.id === r.id)?.label ?? '').trim();
        if (!label || voids.has(r.id)) continue;
        const [x, y] = toScreen(v, ...labelAnchor(r.polygon));
        const f = fitRoomText(ctx, v, r.polygon, x, y, [label, roomNumber(label)], { font: (px) => `${px}px system-ui, sans-serif`, size: 10, placed: taken });
        if (!f || overlapsKept(v, kept, f.rect)) continue;
        taken.push(f.rect); ctx.fillText(f.text, x, y);
      }
      // One "Residential (not simulated)" note per area, where it fits clear of the room labels.
      ctx.font = '11px system-ui, sans-serif';
      for (const l of dl.labels) {
        const [x, y] = toScreen(v, l.at[0], l.at[1]), w = ctx.measureText(l.text).width, h = 12, rect: LabelRect = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
        if (!overlapsKept(v, kept, rect) && !taken.some((t) => t[0] < rect[2] && t[2] > rect[0] && t[1] < rect[3] && t[3] > rect[1])) ctx.fillText(l.text, x, y);
      }
    }
    ctx.restore();
  }
}
/** Label of the void symbol (the same plain words as `layers/plan.ts` OPEN_TO_BELOW). */
const OPEN_TO_BELOW = 'Open to below';
const VOID_FONT = '9px system-ui, -apple-system, "Segoe UI", sans-serif';
/**
 * The open-to-below symbol over a context section's hatch (owner 2026-11-06): a thin dashed outline and two dashed diagonals
 * (bounding-box corners, clipped to the outline) in the pencil colour, no paper fill (the hatch stays visible), and the small
 * label "Open to below" on a paper plate where it fits, moved below the area's context label when the two would meet.
 */
function drawVoidSymbol(ctx: CanvasRenderingContext2D, v: View, polygon: Pt[], label: boolean, areaLabels: { at: Pt }[]): void {
  const sp = polygon.map((p) => toScreen(v, p[0], p[1]));
  const path = new Path2D();
  sp.forEach(([x, y], k) => (k ? path.lineTo(x, y) : path.moveTo(x, y)));
  path.closePath();
  const xs = sp.map((p) => p[0]), ys = sp.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  ctx.save();
  ctx.globalAlpha = 1; ctx.strokeStyle = PLAN.label; ctx.lineWidth = 0.75; ctx.setLineDash([5, 3]); ctx.stroke(path);
  ctx.save(); ctx.clip(path); ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.moveTo(x1, y0); ctx.lineTo(x0, y1); ctx.stroke(); ctx.restore();
  ctx.setLineDash([]);
  if (label) {
    ctx.font = VOID_FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(OPEN_TO_BELOW).width + 6, h = 12;
    const inside = (sx: number, sy: number) => inPoly(polygon, sx / v.scale + v.ox, v.oy - sy / v.scale);
    const fits = (x: number, y: number) => w < x1 - x0 && h < y1 - y0 && inside(x - w / 2, y - h / 2) && inside(x + w / 2, y - h / 2) && inside(x - w / 2, y + h / 2) && inside(x + w / 2, y + h / 2);
    const [ax, ay] = labelAnchor(polygon);
    let [x, y] = toScreen(v, ax, ay);
    const near = areaLabels.map((l) => toScreen(v, l.at[0], l.at[1])).find(([lx, ly]) => Math.abs(lx - x) < w + 40 && Math.abs(ly - y) < h + 2);
    if (near) y = near[1] + h + 2;
    if (fits(x, y)) {
      ctx.fillStyle = PLAN.background; ctx.fillRect(x - w / 2, y - h / 2, w, h);
      ctx.fillStyle = PLAN.label; ctx.fillText(OPEN_TO_BELOW, x, y + 0.5);
    }
  }
  ctx.restore();
}
/** Outlines of the kept (simulated) rooms drawn on this level, upper volumes drawn open to below excluded. */
function keptOutlines(plan: Plan | undefined, level: string): Pt[][] {
  if (!plan) return [];
  const voids = openToBelow(plan);
  return plan.rooms.filter((r) => r.level === level && !voids.has(r.id)).map((r) => r.polygon);
}
/** A screen text box [x0, y0, x1, y1] overlaps a kept room: a sample of the box inside the room, or a room corner inside the box. */
function overlapsKept(v: View, kept: readonly Pt[][], b: readonly [number, number, number, number]): boolean {
  const w = (sx: number, sy: number): Pt => [sx / v.scale + v.ox, v.oy - sy / v.scale];
  const samples: Pt[] = [];
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 2; j++) samples.push(w(b[0] + ((b[2] - b[0]) * i) / 4, b[1] + ((b[3] - b[1]) * j) / 2));
  const [lo, hi] = [w(b[0], b[3]), w(b[2], b[1])];
  return kept.some((k) => samples.some((p) => inPoly(k, p[0], p[1])) || k.some((p) => p[0] > lo[0] && p[0] < hi[0] && p[1] > lo[1] && p[1] < hi[1]));
}
/** Context room outlines of a level for the 3D model (hatched floor via the drape, light grey walls). */
export function contextRoomsOf(raw: unknown, level: string): { id: string; polygon: Pt[] }[] {
  return (contextRecord(raw)?.rooms ?? []).filter((r) => r.level === level).map((r) => ({ id: r.id, polygon: r.polygon }));
}
