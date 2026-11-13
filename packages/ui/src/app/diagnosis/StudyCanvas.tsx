import { useEffect, useRef } from 'react';
import type { Plan, Pt } from '@behavior-sim/sim-core';
import type { RunSession } from '../session';
import { PlanRenderer, type LayerState, type Legend, type DesignOverlay } from '../../view/PlanRenderer';
import { fitView, toScreen } from '../../view/transform';
import { drawStudyChanges } from '../../layers/studyPlan';
import { drawStudyBearings, SOURCE_ORIENTATION, studyBounds, studyDrawingHeight } from './studyBearings';

export function StudyCanvas(p: { plan: Plan; base: Plan; proposed?: Plan | null; session?: RunSession; levels: string[]; roomIds: string[]; study: boolean; marks: boolean; layers: LayerState; overlay: DesignOverlay; onLegend?: (l: Legend) => void; label: string; locator?: boolean; clearances?: readonly { polygon: readonly Pt[] }[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const renderer = new PlanRenderer(c); renderer.study = true; renderer.scaleBar = false;
    renderer.plan = p.plan; renderer.session = p.session ?? null; renderer.layers = { ...p.layers, labels: false };
    renderer.compositeLevels = p.levels.map(id => p.plan.levels.findIndex(l => l.id === id)).filter(i => i >= 0);
    renderer.level = renderer.compositeLevels[0] ?? 0;
    renderer.design = { ...p.overlay, q: null, diagnosis: null, findings: [], annotation: '#b84424', labelRooms: p.locator ? [] : p.roomIds };
    const proposed = p.proposed ?? p.plan;
    const focused = p.study && [p.base, proposed].some(plan => plan.rooms.some(r => p.roomIds.includes(r.id) && p.levels.includes(r.level)));
    const bounds = studyBounds(p.base, proposed, p.levels, p.roomIds, focused);
    let sized = false;
    const clearScale = () => {
      for (const key of ['metres', 'scaleBarPixels', 'pixelsPerMetre', 'drawingHeight', 'viewOrigin']) delete c.dataset[key];
      c.setAttribute('aria-label', `${p.label}. ${SOURCE_ORIENTATION}`);
    };
    const paint = () => {
      if (!sized) return;
      const ctx = c.getContext('2d')!, v = renderer.view;
      const drawingHeight = studyDrawingHeight(renderer.width, renderer.height, focused, p.locator);
      ctx.save(); ctx.setTransform(c.width / renderer.width, 0, 0, c.width / renderer.width, 0, 0);
      ctx.beginPath(); ctx.rect(0, 0, renderer.width, drawingHeight); ctx.clip();
      renderer.render();
      if (p.marks && p.proposed) drawStudyChanges(ctx, v, p.base, p.proposed, p.levels, p.plan === p.proposed);
      ctx.save();
      for (const area of p.clearances ?? []) { ctx.beginPath(); area.polygon.forEach((pt, i) => { const q=toScreen(v,...pt); if(i)ctx.lineTo(...q);else ctx.moveTo(...q); });ctx.closePath();ctx.fillStyle='rgba(32,104,117,.13)';ctx.fill();ctx.strokeStyle='#206875';ctx.lineWidth=.8;ctx.setLineDash([3,3]);ctx.stroke(); }
      ctx.setLineDash([]);
      if (p.locator) for (const room of p.plan.rooms.filter(r => p.roomIds.includes(r.id) && p.levels.includes(r.level))) { ctx.beginPath();room.polygon.forEach((pt,i)=>{const q=toScreen(v,...pt);if(i)ctx.lineTo(...q);else ctx.moveTo(...q);});ctx.closePath();ctx.fillStyle='rgba(184,68,36,.12)';ctx.fill();ctx.strokeStyle='#b84424';ctx.lineWidth=1;ctx.stroke(); }
      const finding = p.overlay.findings.find(f => f.id === p.overlay.selected);
      if (p.marks && !p.locator && finding?.pin && p.levels.includes(finding.pin.level)) {
        const [x,y] = toScreen(v,...finding.pin.point), hx=x-43,hy=y-42;
        ctx.strokeStyle='#b84424';ctx.lineWidth=1;ctx.setLineDash([3,3]);ctx.beginPath();ctx.arc(x,y,10,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);ctx.beginPath();ctx.moveTo(x-8,y-8);ctx.lineTo(hx+5,hy+5);ctx.stroke();ctx.beginPath();ctx.arc(hx,hy,8,0,Math.PI*2);ctx.fillStyle='#b84424';ctx.fill();ctx.fillStyle='white';ctx.font='700 10px Manrope';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(finding.rank),hx,hy);
      }
      ctx.restore();
      ctx.restore();
      if (!p.locator) {
        ctx.save(); ctx.setTransform(c.width / renderer.width, 0, 0, c.width / renderer.width, 0, 0);
        const bar = drawStudyBearings(ctx, { width: renderer.width, height: renderer.height, view: v, base: p.base, proposed, plan: p.plan, levels: p.levels, roomIds: p.roomIds, focused });
        ctx.restore();
        // Auditable CSS-pixel transform and scale, also available to nonvisual readers.
        if (bar) {
          c.dataset.metres = String(bar.metres); c.dataset.scaleBarPixels = String(bar.pixels);
          c.dataset.pixelsPerMetre = String(v.scale); c.dataset.drawingHeight = String(drawingHeight);
          c.dataset.viewOrigin = `${v.ox},${v.oy}`;
          const selected = p.plan.rooms.filter(r => p.roomIds.includes(r.id) && p.levels.includes(r.level)).map(r => r.label || r.id).join(', ');
          c.setAttribute('aria-label', `${p.label}. Metric scale bar: ${bar.label}. ${SOURCE_ORIENTATION}${focused ? ` Whole-floor locator: selected area outlined in rust, ${selected}.` : ''}`);
        } else clearScale();
      }
      p.onLegend?.(renderer.legend);
    };
    // Leave space around the perimeter so width-constrained drawings retain their outer wall strokes.
    const resize = () => {
      const r = c.getBoundingClientRect();
      sized = Number.isFinite(r.width) && r.width > 0 && Number.isFinite(r.height) && r.height > 0;
      if (!sized) { clearScale(); return; }
      renderer.resize(r.width, r.height);
      // Grid columns may have fractional CSS widths. Preserve those in the transform;
      // rounding them to backing-store pixels would subtly stretch a metric bar.
      renderer.width = r.width; renderer.height = r.height;
      c.style.width = '100%'; c.style.height = '';
      renderer.view = fitView(bounds, r.width, studyDrawingHeight(r.width, r.height, focused, p.locator), 1.5); paint();
    };
    const observer = new ResizeObserver(resize); observer.observe(c); resize();
    const offReplay = p.session?.replay.onChange(paint), offSession = p.session?.onChange(paint);
    return () => { observer.disconnect(); offReplay?.(); offSession?.(); };
  }, [p.plan, p.base, p.proposed, p.session, p.levels.join('|'), p.roomIds.join('|'), p.study, p.marks, p.layers, p.overlay, p.onLegend, p.locator, p.clearances]);
  return <canvas className="study-canvas" ref={canvas} role="img" aria-label={`${p.label}. ${SOURCE_ORIENTATION}`} />;
}
