import { centroid, isPassable, type Plan, type Pt } from '@behavior-sim/sim-core';
import { wallEdges } from './plan';
import { displayName } from '../app/names';
import { toScreen, type View } from '../view/transform';

/** The approved study's thin architectural linework, using the live plan's geometry. */
export function drawStudyPlan(ctx: CanvasRenderingContext2D, v: View, plan: Plan, level: string, pass: 'fill' | 'line', selected?: readonly string[]) {
  const path = (ps: readonly Pt[], close = true) => { ctx.beginPath(); ps.forEach((p, i) => { const q = toScreen(v, ...p); if (i) ctx.lineTo(...q); else ctx.moveTo(...q); }); if (close) ctx.closePath(); };
  ctx.save();
  if (pass === 'fill') {
    for (const r of plan.rooms.filter(r => r.level === level)) { path(r.polygon); ctx.fillStyle = r.tag === 'stair' ? '#e9edeb' : selected?.includes(r.id) ? '#f8faf8' : '#ffffff'; ctx.fill(); }
  } else {
    for (const o of plan.obstacles.filter(o => o.level === level)) {
      path(o.polygon ?? o.segment ?? [], !!o.polygon); ctx.fillStyle = '#e9edeb'; ctx.strokeStyle = '#96a4a0'; ctx.lineWidth = Math.max(.5, v.scale * .055); if (o.polygon) ctx.fill(); ctx.stroke();
    }
    for (const t of plan.targets.filter(t => t.level === level && (t.type === 'desk' || t.type === 'seat'))) {
      ctx.beginPath(); ctx.arc(...toScreen(v, ...t.point), v.scale * (t.type === 'desk' ? .18 : .12), 0, 2 * Math.PI); ctx.fillStyle = 'white'; ctx.strokeStyle = '#93a29b'; ctx.lineWidth = .6; ctx.fill(); ctx.stroke();
    }
    ctx.strokeStyle = '#52615e'; ctx.lineWidth = Math.max(.7, v.scale * .09);
    for (const w of wallEdges(plan, level)) { path([w.a, w.b], false); ctx.stroke(); }
    for (const d of plan.doors.filter(d => d.level === level && isPassable(d))) { path(d.segment, false); ctx.strokeStyle = 'white'; ctx.lineWidth = Math.max(2.5, v.scale * .16); ctx.stroke(); }
    ctx.font = '10px Manrope, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const r of plan.rooms.filter(r => r.level === level)) {
      const name = displayName(r), [x, cy] = toScreen(v, ...centroid(r.polygon));
      const y = selected?.includes(r.id) ? toScreen(v,x,Math.max(...r.polygon.map(p=>p[1])))[1]+14 : cy;
      const span = (Math.max(...r.polygon.map(p => p[0])) - Math.min(...r.polygon.map(p => p[0]))) * v.scale;
      if (!selected?.includes(r.id) && (span < ctx.measureText(name).width + 12 || r.area_m2 * v.scale * v.scale < 4000)) continue;
      ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineWidth = 3; ctx.strokeText(name, x, y); ctx.fillStyle = '#252e32'; ctx.fillText(name, x, y);
    }
  }
  ctx.restore();
}

/** Added and removed geometry only; orange never stands for an unmeasured performance improvement. */
export function drawStudyChanges(ctx: CanvasRenderingContext2D, v: View, base: Plan, proposed: Plan, levels: readonly string[], proposedDrawing = true) {
  ctx.save(); ctx.strokeStyle = '#b84424'; ctx.fillStyle = 'rgba(184,68,36,.12)'; ctx.lineWidth = 2;
  const groups = ['obstacles', 'rooms', 'doors', 'targets'] as const;
  for (const group of groups) {
    const geometry = (item: (Plan[typeof group])[number]) => 'polygon' in item && item.polygon ? item.polygon : 'segment' in item && item.segment ? item.segment : 'point' in item ? [item.point] : [];
    for (const [from, to, removed] of [[base, proposed, true], [proposed, base, false]] as const) {
      for (const item of from[group].filter(i => levels.includes(i.level))) {
        const before = to[group].find(i => i.id === item.id);
        if (before && JSON.stringify(geometry(before)) === JSON.stringify(geometry(item))) continue;
        const points = geometry(item); if (!points.length) continue;
        // Dashed always means removed. A future addition is drawn only on the proposal.
        if (!proposedDrawing && !removed) continue;
        ctx.setLineDash(removed ? [4, 3] : []); ctx.beginPath();
        points.forEach((p, i) => { const q = toScreen(v, ...p); if (i) ctx.lineTo(...q); else ctx.moveTo(...q); });
        if (points.length > 2) { ctx.closePath(); if (proposedDrawing) ctx.fill(); } else if (points.length === 1) ctx.arc(...toScreen(v, ...points[0]), 4, 0, 2 * Math.PI);
        ctx.stroke();
        if (proposedDrawing && !removed && group === 'obstacles' && points.length === 2) {
          const [x,y]=toScreen(v,(points[0][0]+points[1][0])/2,(points[0][1]+points[1][1])/2);
          ctx.setLineDash([]);ctx.font='600 10px Manrope, sans-serif';ctx.textAlign='left';ctx.textBaseline='bottom';ctx.fillStyle='#b84424';ctx.fillText('Added screen / partition',x+8,y-6);
        }
      }
    }
  }
  ctx.restore();
}
