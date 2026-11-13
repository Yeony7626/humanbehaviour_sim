import { useEffect, useMemo, useRef, useState } from 'react';
import type { RunSession } from '../session';
import { fitView, levelBox, toScreen } from '../../view/transform';
import { paintQuietPlan } from '../quiet/draw';
import { drawPlanPerson } from '../landing/pixelPeople';
import type { Pose } from './data';
import { useReducedMotion } from './useReducedMotion';

export function PersonaPlan({ session, person, pose, time, fallbackLevel }: { session: RunSession; person: number; pose: Pose | null; time: number; fallbackLevel: number }) {
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(600);
  const reducedMotion = useReducedMotion();
  const level = pose?.level ?? fallbackLevel;
  const id = session.plan.levels[level]?.id ?? session.plan.levels[0].id;
  const trail = useMemo(() => {
    const tr = session.trajectories, points: { x: number; y: number; t: number; level: number }[] = [];
    if (tr) for (let k = 0; k < tr.t.length; k++) for (let j = tr.off[k]; j < tr.off[k + 1]; j++) if (tr.id[j] === person) points.push({ x: tr.x[j], y: tr.y[j], t: tr.t[k], level: tr.lv[j] });
    return points;
  }, [session, person]);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.floor(e.contentRect.width))));
    ro.observe(box.current); return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const c = cv.current, ctx = c?.getContext('2d'); if (!c || !ctx) return;
    const h = 420, dpr = window.devicePixelRatio || 1, view = fitView(levelBox(session.plan, id), width, h, 2);
    c.width = width * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintQuietPlan(ctx, view, width, h, session.plan, id);
    ctx.strokeStyle = '#b3823d'; ctx.lineWidth = 1.6; ctx.beginPath();
    let previous: typeof trail[number] | null = null;
    for (const p of trail) {
      if (p.t > time) break;
      if (p.level !== level) { previous = null; continue; }
      const [x, y] = toScreen(view, p.x, p.y);
      if (previous && p.t - previous.t <= (session.trajectories?.sample_s ?? 1) * 1.5) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      previous = p;
    }
    ctx.stroke();
    if (pose) {
      const [x, y] = toScreen(view, pose.x, pose.y);
      ctx.strokeStyle = '#b3823d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.stroke();
      drawPlanPerson(ctx, x, y, person, pose.heading, !reducedMotion && (pose.state === 1 || pose.state === 2), time, 2);
    }
  }, [session, person, pose, time, trail, width, id, level, reducedMotion]);
  return <figure className="persona-plan" ref={box}><canvas ref={cv} style={{ width: '100%', height: 420 }} role="img" aria-label={`Person ${person}'s recorded route on ${id}`} /><figcaption>{session.plan.levels[level]?.name || id} · recorded route up to this moment</figcaption></figure>;
}
