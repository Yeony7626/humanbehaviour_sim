// Element layer (spec §1.2; owner 2026-10-20, elements): the plan's elements drawn by what they do, in the neutral
// theme role only (no data hue): footprints as furniture fill with an outline, raised ones dashed; segment planes as
// lines — solid = wall ink, glazed = thin double line, frosted = ink hatched on the band, perforated = dotted; passable
// ones lighter. The selected element in the selection role, edited / new ones with a halo.
import { resolveElement, type Plan } from '@behavior-sim/sim-core';
import { FONT } from '../charts/core';
import { HALO, INK, PLAN, SELECTION, withAlpha } from '../view/theme';
import { toScreen, type View } from '../view/transform';

export interface ElementDrawOpts { selected?: string | null; changed?: ReadonlySet<string>; labels?: boolean; ghost?: { a: [number, number]; b: [number, number] } | null }

export function drawElements(ctx: CanvasRenderingContext2D, v: View, plan: Plan, levelId: string, o: ElementDrawOpts = {}) {
  ctx.save();
  ctx.lineCap = 'butt';
  for (const raw of plan.obstacles) {
    if (raw.level !== levelId) continue;
    const e = resolveElement(raw), sel = o.selected === e.id, changed = o.changed?.has(e.id);
    const ink = sel ? SELECTION : PLAN.label, passable = e.walk === 'passable';
    if (e.polygon) {
      ctx.beginPath();
      e.polygon.forEach((p, i) => { const [x, y] = toScreen(v, p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.closePath();
      if (changed) { ctx.strokeStyle = withAlpha(SELECTION, 0.25); ctx.lineWidth = 7; ctx.stroke(); }
      ctx.globalAlpha = e.see_through === 'glazed' ? 0.18 : passable ? 0.25 : 0.45;
      ctx.fillStyle = PLAN.furniture; ctx.fill(); ctx.globalAlpha = 1;
      ctx.setLineDash(e.bottom_m > 0 || passable ? [4, 3] : e.see_through === 'perforated' ? [1.5, 2] : []);
      ctx.strokeStyle = ink; ctx.lineWidth = sel ? 2.2 : .65; ctx.stroke(); ctx.setLineDash([]);
      continue;
    }
    const [a, b] = e.segment!, [ax, ay] = toScreen(v, a[0], a[1]), [bx, by] = toScreen(v, b[0], b[1]);
    const L = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / L, ny = (bx - ax) / L;
    const w = Math.max(2.5, Math.min(6, e.thickness_m * v.scale));
    if (changed) { ctx.strokeStyle = withAlpha(SELECTION, 0.25); ctx.lineWidth = w + 7; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); }
    ctx.globalAlpha = passable ? 0.55 : 1;
    if (e.see_through === 'glazed') {
      ctx.strokeStyle = ink; ctx.lineWidth = sel ? 1.6 : 0.9;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(ax + (s * nx * w) / 2, ay + (s * ny * w) / 2); ctx.lineTo(bx + (s * nx * w) / 2, by + (s * ny * w) / 2); ctx.stroke(); }
    } else if (e.see_through === 'frosted') {
      ctx.strokeStyle = ink; ctx.lineWidth = sel ? 1.6 : 0.9;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(ax + (s * nx * w) / 2, ay + (s * ny * w) / 2); ctx.lineTo(bx + (s * nx * w) / 2, by + (s * ny * w) / 2); ctx.stroke(); }
      const n = Math.max(2, Math.floor(L / 5));
      ctx.beginPath();
      for (let i = 0; i <= n; i++) { const t = i / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t; ctx.moveTo(x - (nx * w) / 2 - ((bx - ax) / L) * 2, y - (ny * w) / 2 - ((by - ay) / L) * 2); ctx.lineTo(x + (nx * w) / 2 + ((bx - ax) / L) * 2, y + (ny * w) / 2 + ((by - ay) / L) * 2); }
      ctx.stroke();
    } else {
      ctx.strokeStyle = ink; ctx.lineWidth = w;
      ctx.setLineDash(e.see_through === 'perforated' ? [2, 2] : e.bottom_m > 0 ? [6, 3] : []);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
  }
  if (o.ghost) {
    const [ax, ay] = toScreen(v, o.ghost.a[0], o.ghost.a[1]), [bx, by] = toScreen(v, o.ghost.b[0], o.ghost.b[1]);
    ctx.strokeStyle = SELECTION; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
  }
  if (o.labels) {
    ctx.font = `600 11px ${FONT}`; ctx.textBaseline = 'middle';
    for (const raw of plan.obstacles) {
      if (raw.level !== levelId || !(o.changed?.has(raw.id) || o.selected === raw.id)) continue;
      const pts = raw.polygon ?? raw.segment!, cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const [x, y] = toScreen(v, cx, cy), t = raw.name ?? raw.category ?? raw.id, tw = ctx.measureText(t).width;
      ctx.fillStyle = HALO; ctx.fillRect(x + 8, y - 8, tw + 8, 16);
      ctx.fillStyle = o.selected === raw.id ? SELECTION : INK.primary; ctx.fillText(t, x + 12, y);
    }
  }
  ctx.restore();
}
