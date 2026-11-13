// The edited plan of a tier-2 variant with the base outline dashed under it (spec §11.2 "UI contract, plan edits":
// "the base outline dashed under the edited plan"), one canvas per level, true scale.
import { useLayoutEffect, useRef } from 'react';
import type { Plan, Pt } from '@behavior-sim/sim-core';
import { drawPlan, drawPlanLabels, drawWalls } from '../../layers/plan';
import { drawElements } from '../../layers/elements';
import { PLAN, STUDY } from '../../view/theme';
import { fitView, levelBox, toScreen } from '../../view/transform';
import { floorPlan } from '../../view/floors';

export function VariantPlan({ plan, base, boundsPlan = base, levelId, width, height, label }: { plan: Plan; base: Plan; boundsPlan?: Plan; /** One level, or the member levels of a split floor ("L1 - Block x") drawn together. */ levelId: string | readonly string[]; width: number; height: number; label: string }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const ids = typeof levelId === 'string' ? [levelId] : [...levelId], idsKey = ids.join('|');
  useLayoutEffect(() => {
    const c = cv.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr); c.height = Math.round(height * dpr); c.style.width = `${width}px`; c.style.height = `${height}px`;
    const ctx = c.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const box = levelBox(boundsPlan, levelId), b2 = levelBox(plan, levelId);
    const v = fitView({ x0: Math.min(box.x0, b2.x0), y0: Math.min(box.y0, b2.y0), x1: Math.max(box.x1, b2.x1), y1: Math.max(box.y1, b2.y1) }, width, height, 1.5);
    ctx.fillStyle = PLAN.background; ctx.fillRect(0, 0, width, height);
    for (const id of ids) drawPlan(ctx, v, plan, id, { labels: false, targets: true, conventions: true });
    for (const id of ids) drawElements(ctx,v,plan,id);
    for (const id of ids) drawWalls(ctx, v, plan, id, { labels: false, targets: false, conventions: true });
    // Rooms whose outline changed: the variant's in accent, the base's dashed.
    const same = (a: readonly Pt[], b: readonly Pt[]) => JSON.stringify(a) === JSON.stringify(b);
    const path = (poly: readonly Pt[]) => { ctx.beginPath(); poly.forEach((q, i) => { const [x, y] = toScreen(v, q[0], q[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); };
    for (const r of plan.rooms.filter((x) => ids.includes(x.level))) {
      const was = base.rooms.find((x) => x.id === r.id);
      if (was && same(was.polygon, r.polygon) && was.tag === r.tag) continue;
      path(r.polygon); ctx.fillStyle = STUDY.editWash; ctx.fill(); ctx.strokeStyle = STUDY.edit; ctx.lineWidth = 2; ctx.stroke();
    }
    ctx.setLineDash([5, 4]); ctx.strokeStyle = STUDY.existing; ctx.lineWidth = 1.2;
    for (const r of base.rooms.filter((x) => ids.includes(x.level))) { path(r.polygon); ctx.stroke(); }
    ctx.setLineDash([]);
    const named = ids.length > 1 ? floorPlan(plan, ids) : plan;
    for (const id of ids) drawPlanLabels(ctx, v, named, id, { halo: true });
  }, [plan, base, boundsPlan, idsKey, width, height]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={cv} role="img" aria-label={label} data-testid="diag-variant-plan" />;
}
