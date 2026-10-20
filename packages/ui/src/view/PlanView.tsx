// One level of the plan as a canvas: fits the level into its box, Ctrl/⌘ + wheel = zoom about the cursor, drag = pan,
// double-click = fit again. Repaints when the replay playhead, the session data, the layer settings or the design
// overlay change. `focus` (a finding pin) zooms to a point.
import { useEffect, useRef } from 'react';
import type { RunSession } from '../app/session';
import { PlanRenderer, type DesignOverlay, type LayerState, type Legend } from './PlanRenderer';
import { fitView, levelBox, toWorld } from './transform';
import type { VgaResult } from '../layers/syntaxOverlay';
import type { FlowController } from '../app/flow/controller';
import { EMPTY_MOVEMENT } from '../layers/movement';

export interface Focus { level: string; point: [number, number]; key: number }

export function PlanView(props: {
  session: RunSession; level: number; layers: LayerState; highlightRoom: string | null; vga: Map<string, VgaResult>;
  version: number; onLegend?: (l: Legend) => void; register?: (level: number, r: PlanRenderer | null) => void; height: number;
  design?: DesignOverlay; focus?: Focus | null;
  /** Animated flow layers (drawn while `flowOn`). */
  flow?: FlowController; flowOn?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const r = useRef<PlanRenderer | null>(null);
  const fitted = useRef(false);
  const raf = useRef(0);
  const { session, level } = props;

  const paint = () => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => { r.current?.render(); if (r.current) props.onLegend?.(r.current.legend); });
  };

  useEffect(() => {
    const ren = new PlanRenderer(cv.current!);
    r.current = ren; props.register?.(level, ren);
    let alive = true, fitRaf = 0;
    // Guarded: the ResizeObserver can fire after unmount or while a scene with fewer levels is loading (the old
    // null-ref: clientWidth / levels[level] read on a detached box or a missing level).
    const fit = () => {
      const el = box.current, lv = session.plan?.levels[level];
      if (!alive || !el || !cv.current) return;
      ren.resize(el.clientWidth, el.clientHeight);
      if (lv) ren.view = fitView(levelBox(session.plan, lv.id), ren.width, ren.height, 1);
      fitted.current = !!lv;
      ren.render();
    };
    const ro = new ResizeObserver(() => { cancelAnimationFrame(fitRaf); fitRaf = requestAnimationFrame(fit); });
    if (box.current) ro.observe(box.current);
    const offR = session.replay.onChange(paint), offS = session.onChange(() => { if (!fitted.current && session.plan) fit(); paint(); });
    return () => { alive = false; ro.disconnect(); cancelAnimationFrame(fitRaf); offR(); offS(); props.register?.(level, null); cancelAnimationFrame(raf.current); r.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, level]);

  useEffect(() => {
    const ren = r.current;
    if (!ren) return;
    ren.session = session; ren.level = level; ren.layers = props.layers; ren.highlightRoom = props.highlightRoom; ren.vga = props.vga;
    if (props.design) ren.design = props.design;
    paint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.layers, props.highlightRoom, props.vga, props.version, props.design, session, level]);

  // Animated flow: hold the clock and repaint on every tick while on.
  useEffect(() => {
    const ren = r.current, f = props.flow;
    if (!ren) return;
    if (!f || !props.flowOn) { ren.movement = EMPTY_MOVEMENT; paint(); return; }
    const sync = () => { if (r.current) { r.current.movement = f.overlay(); paint(); } };
    sync();
    const off = f.onTick(sync), release = f.clock.hold();
    return () => { off(); release(); if (r.current) r.current.movement = EMPTY_MOVEMENT; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.flow, props.flowOn, session, level]);

  // Zoom to a finding pin on this level.
  useEffect(() => {
    const ren = r.current, f = props.focus;
    if (!ren || !f || session.plan?.levels[level]?.id !== f.level) return;
    const scale = Math.max(ren.view.scale, 36);
    ren.view = { scale, ox: f.point[0] - ren.width / 2 / scale, oy: f.point[1] + ren.height / 2 / scale };
    paint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focus?.key]);

  // Zoom / pan.
  useEffect(() => {
    const c = cv.current!;
    let drag: { x: number; y: number; ox: number; oy: number } | null = null;
    const wheel = (e: WheelEvent) => {
      const ren = r.current; if (!ren || !(e.ctrlKey || e.metaKey)) return; // plain wheel scrolls the page
      e.preventDefault();
      const [wx, wy] = toWorld(ren.view, e.offsetX, e.offsetY), k = Math.exp(-e.deltaY * 0.0015);
      const scale = Math.max(4, Math.min(200, ren.view.scale * k));
      ren.view = { scale, ox: wx - e.offsetX / scale, oy: wy + e.offsetY / scale };
      paint();
    };
    const down = (e: PointerEvent) => { const ren = r.current; if (!ren) return; drag = { x: e.clientX, y: e.clientY, ox: ren.view.ox, oy: ren.view.oy }; c.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      const ren = r.current; if (!ren) return;
      if (!drag) {
        // Hover: pin clusters fan out, the canvas title names what is under the cursor (pins, door callouts, rooms).
        ren.hover = [e.offsetX, e.offsetY];
        const t = ren.hoverText(e.offsetX, e.offsetY);
        if (c.title !== t) c.title = t;
        if (ren.design.findings.length) paint();
        return;
      }
      ren.view = { ...ren.view, ox: drag.ox - (e.clientX - drag.x) / ren.view.scale, oy: drag.oy + (e.clientY - drag.y) / ren.view.scale };
      paint();
    };
    const up = () => { drag = null; };
    const leave = () => { const ren = r.current; if (ren && ren.hover) { ren.hover = null; paint(); } };
    const dbl = () => { const ren = r.current, lv = session.plan?.levels[level]; if (!ren || !lv) return; ren.view = fitView(levelBox(session.plan, lv.id), ren.width, ren.height, 1); paint(); };
    c.addEventListener('wheel', wheel, { passive: false }); c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up); c.addEventListener('dblclick', dbl); c.addEventListener('pointerleave', leave);
    return () => { c.removeEventListener('wheel', wheel); c.removeEventListener('pointerdown', down); c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); c.removeEventListener('dblclick', dbl); c.removeEventListener('pointerleave', leave); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, level]);

  const lv = session.plan?.levels[level];
  return (
    <div className="planview" style={{ height: props.height }}>
      <div className="planview-label">{lv ? `${lv.id}${lv.name ? ` · ${lv.name}` : ''}` : ''}</div>
      <div ref={box} className="planview-box"><canvas ref={cv} /></div>
    </div>
  );
}
