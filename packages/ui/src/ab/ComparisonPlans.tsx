import { useEffect, useRef, useState } from 'react';
import type { Plan } from '@behavior-sim/sim-core';
import { drawPlan, drawPlanLabels, drawWalls } from '../layers/plan';
import { drawScaleBar } from '../layers/design';
import { levelBox, type View } from '../view/transform';

/** Both drawings share one pixels/metre scale, even when floor plates differ. */
export function ComparisonPlans({ a, b, nameA, nameB }: { a: Plan; b: Plan; nameA: string; nameB: string }) {
  const [level, setLevel] = useState(0);
  const root = useRef<HTMLDivElement>(null), ca = useRef<HTMLCanvasElement>(null), cb = useRef<HTMLCanvasElement>(null);
  const count = Math.max(a.levels.length, b.levels.length);
  const shown = Math.min(level, count - 1);
  useEffect(() => {
    if (!root.current) return;
    const draw = () => {
      const pairs = [[a, ca.current], [b, cb.current]] as const;
      const boxes = pairs.map(([p]) => p.levels[shown] ? levelBox(p, p.levels[shown].id) : null);
      const sizes = pairs.map(([, c]) => ({ w: c?.clientWidth ?? 0, h: c?.clientHeight ?? 0 }));
      if (sizes.some(({ w, h }) => !w || !h)) return;
      const scale = Math.min(...boxes.map((box, i) => box ? Math.min(sizes[i].w / (box.x1 - box.x0 + 4), sizes[i].h / (box.y1 - box.y0 + 4)) : Infinity));
      const dpr = window.devicePixelRatio || 1;
      pairs.forEach(([p, canvas], i) => {
        if (!canvas) return;
        const { w, h } = sizes[i];
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        const ctx = canvas.getContext('2d'); if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
        const box = boxes[i];
        if (!box || !(scale > 0)) { ctx.fillStyle = '#626d5d'; ctx.font = '14px sans-serif'; ctx.fillText('No corresponding level', 24, 45); return; }
        const v: View = { scale, ox: (box.x0 + box.x1) / 2 - w / (2 * scale), oy: (box.y0 + box.y1) / 2 + h / (2 * scale) };
        const opts = { labels: false, targets: true, conventions: true };
        drawPlan(ctx, v, p, p.levels[shown].id, opts);
        drawWalls(ctx, v, p, p.levels[shown].id, opts);
        drawPlanLabels(ctx, v, p, p.levels[shown].id, { halo: true });
        drawScaleBar(ctx, v, w, h);
      });
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(draw);
    observer?.observe(root.current); window.addEventListener('resize', draw); draw();
    return () => { observer?.disconnect(); window.removeEventListener('resize', draw); };
  }, [a, b, shown]);
  return <section className="comparison-drawings" aria-label="Plan options at the same scale">
    <div className="comparison-drawing-tools"><span>Same drawing scale · plan geometry</span>{count > 1 && <label>Level <select value={shown} onChange={(e) => setLevel(Number(e.target.value))}>{Array.from({ length: count }, (_, i) => <option key={i} value={i}>{a.levels[i]?.id ?? b.levels[i]?.id}</option>)}</select></label>}</div>
    <div className="comparison-plan-pair" ref={root}>
      <figure><figcaption><span>A</span><strong>{nameA}</strong></figcaption><canvas ref={ca} aria-label={`Plan A: ${nameA}`} role="img" /></figure>
      <figure><figcaption><span>B</span><strong>{nameB}</strong></figcaption><canvas ref={cb} aria-label={`Plan B: ${nameB}`} role="img" /></figure>
    </div>
  </section>;
}
