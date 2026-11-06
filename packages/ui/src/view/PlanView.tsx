// One level of the plan as a canvas: fits the level into its box; drag = pan, Ctrl/⌘ + wheel = zoom about the cursor,
// double-click / Esc / "Fit plan" = fit again. Repaints when the replay playhead, the session data, the layer settings
// or the design overlay change. P6 visual review round 2: clicks and hover on the plan (R2F1: pins pick their finding,
// "+N" chips fan out, door callouts / Q2 circles / rooms open a popover, a 150 ms custom tooltip, a pointer cursor over
// anything clickable); `focus` frames a finding (R2F7a: its pin and members + 3 m, ≤ 2.5 × the fit scale, 300 ms).
import { holdVisible } from '../app/flow/clock';
import { drawFocusRing, usePlanFocus } from './focusStore';
import { useEffect, useRef, useState } from 'react';
import type { Plan, Pt } from '@behavior-sim/sim-core';
import type { RunSession } from '../app/session';
import { PlanRenderer, type DesignOverlay, type LayerState, type Legend } from './PlanRenderer';
import { fitView, levelBox, toWorld, type View } from './transform';
import type { VgaResult } from '../layers/syntaxOverlay';
import type { FlowController } from '../app/flow/controller';
import { EMPTY_MOVEMENT } from '../layers/movement';
import { dispatchClick, hitAt } from './interact';
import { attachPlanPointer } from './pointer';
import { PlanTips, usePlanTips } from './PlanTips';
import { levelShort } from './floors';

export interface Focus { level: string; point: [number, number]; key: number; /** Points the frame must include (finding members). */ extent?: readonly Pt[] }

/** Focus frame margin [m] and cap (× the fit scale), animation length [ms] (R2F7a). */
export const FOCUS_PAD_M = 3, FOCUS_MAX_K = 2.5, FOCUS_MS = 300;

/** View that frames `points` + FOCUS_PAD_M in a w × h canvas, at most FOCUS_MAX_K × the fit scale (never below fit). */
export function focusView(points: readonly (readonly [number, number])[], w: number, h: number, fitScale: number): View {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const x0 = Math.min(...xs) - FOCUS_PAD_M, x1 = Math.max(...xs) + FOCUS_PAD_M, y0 = Math.min(...ys) - FOCUS_PAD_M, y1 = Math.max(...ys) + FOCUS_PAD_M;
  const scale = Math.max(fitScale, Math.min(FOCUS_MAX_K * fitScale, w / (x1 - x0), h / (y1 - y0)));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return { scale, ox: cx - w / 2 / scale, oy: cy + h / 2 / scale };
}

export function PlanView(props: {
  session: RunSession; level: number; layers: LayerState; highlightRoom: string | null; vga: Map<string, VgaResult>;
  version: number; onLegend?: (l: Legend) => void; register?: (level: number, r: PlanRenderer | null) => void; height: number;
  compositeLevels?: number[];
  /** Corner label instead of the level id and name (a split floor: "L1", owner 2026-11-05). */
  label?: string;
  design?: DesignOverlay; focus?: Focus | null;
  /** Animated flow layers (drawn while `flowOn`). */
  flow?: FlowController; flowOn?: boolean;
  /** A finding pin was clicked (R2F1): select its card and frame it. */
  onPick?: (findingId: string) => void;
  /** Fit request (the "Fit plan" button lives here; Esc anywhere): bump to fit. */
  fitKey?: number;
  /** A Q1 core callout box was clicked (R3-FIX1e): highlight that core group. */
  onCore?: (key: string) => void;
  /** The view went back to the whole level (Fit plan, Esc, double-click): the App drops its focus chip (R3-FIX2c). */
  onFit?: () => void;
  /** Width [px] kept free on the right of the fitted plan for the door callouts (Flow, R3-FIX4d). */
  gutter?: number;
  /** The view left or came back to the fit (R4-FIX1b): the App shows the focus chip whenever it is not at fit. */
  onViewChange?: (atFit: boolean) => void;
  /** Title strip (R4-FIX8c) drawn along the canvas bottom. */
  title?: string[];
  /** People on a question tab as small dark ticks (R4-FIX1d). */
  peopleTicks?: boolean;
  /** Draw this plan instead of the session's (Plan diagnosis, owner 2026-10-22: the A/B partner's plan, no replay of it;
   *  people, fields and replay layers stay off there). */
  plan?: Plan;
}) {
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const r = useRef<PlanRenderer | null>(null);
  const fitted = useRef(false);
  const raf = useRef(0), anim = useRef(0);
  const { session, level } = props;
  const planRef = useRef(props.plan); planRef.current = props.plan;
  const planNow = (): RunSession['plan'] => planRef.current ?? session.plan;
  const showsLevel=(id:string)=>props.compositeLevels ? props.compositeLevels.some(i=>planNow().levels[i]?.id===id) : planNow().levels[level]?.id===id;
  const tips = usePlanTips();
  const tipsRef = useRef(tips); tipsRef.current = tips;
  const pickRef = useRef(props.onPick); pickRef.current = props.onPick;
  const coreRef = useRef(props.onCore); coreRef.current = props.onCore;
  const fitRef = useRef(props.onFit); fitRef.current = props.onFit;
  const gutterRef = useRef(props.gutter ?? 0); gutterRef.current = props.gutter ?? 0;
  const viewRef = useRef(props.onViewChange); viewRef.current = props.onViewChange;
  // The title strip and the scale bar sit under the plan: fit above them (R4-FIX8c).
  const fitBox = (ren: PlanRenderer, id: string) => fitView(levelBox(planNow(), props.compositeLevels?.map(i=>planNow().levels[i].id) ?? id), Math.max(200, ren.width - gutterRef.current), Math.max(120, ren.height - (ren.title.length ? 22 : 0)), 1);
  const [w, setW] = useState(800);
  // Numbered room key (R5-FIX7): rooms whose name did not fit get a number on the plan, listed here under the plan.
  const [roomKey, setRoomKey] = useState({ text: '', count: 0 });
  const syncKey = () => { const k = r.current?.roomKey ?? []; const text = k.map((x) => `${x.n} ${x.name}`).join(' · '); setRoomKey((o) => (o.text === text && o.count === k.length ? o : { text, count: k.length })); };
  const atFit = useRef(true);
  const drawnKeyRef = useRef(props.compositeLevels?.join(',') ?? '');
  /** Report whether the view is at fit (R4-FIX1b), only on a change. */
  const report = () => {
    const ren = r.current, lv = planNow()?.levels[level];
    if (!ren || !lv) return;
    const f = fitBox(ren, lv.id);
    ren.fitScale = f.scale;
    const now = Math.abs(ren.view.scale / f.scale - 1) < 0.02 && Math.abs(ren.view.ox - f.ox) * f.scale < 4 && Math.abs(ren.view.oy - f.oy) * f.scale < 4;
    if (now !== atFit.current) { atFit.current = now; viewRef.current?.(now); }
  };

  const paint = () => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => { report(); r.current?.render(); ringNow(); if (r.current) { props.onLegend?.(r.current.legend); syncKey(); } });
  };
  // A table row elsewhere names a place (UX loop 1, R7b / R11d): frame it on this level and pulse a ring round it.
  const { focus: pf, pulse } = usePlanFocus();
  const pfRef = useRef(pf); pfRef.current = pf; const pulseRef = useRef(pulse); pulseRef.current = pulse;
  const ringNow = () => {
    const ren = r.current, lv = planNow()?.levels[level], f = pfRef.current;
    if (!ren || !lv || !f || !showsLevel(f.level)) return;
    const ctx = ren.canvas.getContext('2d'); if (!ctx) return;
    const dpr = ren.canvas.width / Math.max(1, ren.width);
    ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawFocusRing(ctx, ren.view, f.level, f, pulseRef.current); ctx.restore();
  };
  useEffect(() => { if (pf) paint(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [pf?.key, pulse]);
  useEffect(() => {
    const ren = r.current, lv = planNow()?.levels[level], fv = fitScale();
    if (!ren || !pf || !lv || !fv || !showsLevel(pf.level)) return;
    animateTo(focusView([pf.point], ren.width, ren.height, fv.scale));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pf?.key]);
  const fitScale = () => { const ren = r.current, lv = planNow()?.levels[level]; return ren && lv ? fitBox(ren, lv.id) : null; };
  /** Animate the view to `to` over FOCUS_MS (ease-out). */
  const animateTo = (to: View, ms = FOCUS_MS) => {
    const ren = r.current; if (!ren) return;
    cancelAnimationFrame(anim.current);
    const from = ren.view, t0 = performance.now();
    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / ms), e = 1 - (1 - u) ** 3;
      if (!r.current) return;
      // Interpolate the centre and the log of the scale (a straight zoom).
      const cx = (a: View) => a.ox + ren.width / 2 / a.scale, cy = (a: View) => a.oy - ren.height / 2 / a.scale;
      const scale = Math.exp(Math.log(from.scale) + (Math.log(to.scale) - Math.log(from.scale)) * e);
      const x = cx(from) + (cx(to) - cx(from)) * e, y = cy(from) + (cy(to) - cy(from)) * e;
      r.current.view = { scale, ox: x - ren.width / 2 / scale, oy: y + ren.height / 2 / scale };
      r.current.render(); props.onLegend?.(r.current.legend);
      if (u < 1) anim.current = requestAnimationFrame(step); else report();
    };
    anim.current = requestAnimationFrame(step);
  };
  const fit = (animated = false) => { const v = fitScale(); if (!v || !r.current) return; tipsRef.current.setPop(null); r.current.halo = null; fitRef.current?.(); if (animated) animateTo(v); else { r.current.view = v; paint(); } };

  useEffect(() => {
    const ren = new PlanRenderer(cv.current!);
    ren.labelsLast = true; // room labels over people and overlays (R3-FIX6c)
    ren.conventions = true; // wall weights, poché, door swings (R4-FIX8a); never on the render-gate page
    ren.pixelPeople = true;
    r.current = ren; props.register?.(level, ren);
    let alive = true, fitRaf = 0;
    // Guarded: the ResizeObserver can fire after unmount or while a scene with fewer levels is loading (the old
    // null-ref: clientWidth / levels[level] read on a detached box or a missing level).
    const doFit = () => {
      const el = box.current, lv = planNow()?.levels[level];
      if (!alive || !el || !cv.current) return;
      ren.resize(el.clientWidth, el.clientHeight); setW(el.clientWidth);
      // A resize fit wins over a fit animation still running toward the old size (a gutter refit started before the
      // canvas grew, e.g. all levels to one floor, live check 2026-11-05).
      if (lv) { cancelAnimationFrame(anim.current); ren.view = fitBox(ren, lv.id); }
      fitted.current = !!lv;
      ren.render();
      // A fresh fit (mount, resize, back from 3D) reports itself, so the "not at whole-plan view" chip goes (R5-FIX4b).
      report();
    };
    const ro = new ResizeObserver(() => { cancelAnimationFrame(fitRaf); fitRaf = requestAnimationFrame(doFit); });
    if (box.current) ro.observe(box.current);
    const offR = session.replay.onChange(paint), offS = session.onChange(() => { if (!fitted.current && planNow()) doFit(); paint(); });
    return () => { alive = false; ro.disconnect(); cancelAnimationFrame(fitRaf); cancelAnimationFrame(anim.current); offR(); offS(); props.register?.(level, null); cancelAnimationFrame(raf.current); r.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, level]);

  useEffect(() => {
    const ren = r.current;
    if (!ren) return;
    ren.session = session; ren.plan = props.plan ?? null; ren.level = level; ren.compositeLevels = props.compositeLevels ?? null; ren.layers = props.layers; ren.highlightRoom = props.highlightRoom; ren.vga = props.vga;
    if (props.design) ren.design = props.design;
    ren.peopleTicks = !!props.peopleTicks;
    const had = ren.title.length > 0;
    ren.title = props.title ?? [];
    // A title strip appearing or going changes the fit area: refit when the view was at fit.
    // So do the levels drawn (a split floor's members, owner 2026-11-05): refit to the floor when the view was at fit.
    const drawnKey = props.compositeLevels?.join(',') ?? '', drawnChanged = drawnKeyRef.current !== drawnKey;
    drawnKeyRef.current = drawnKey;
    if ((had !== ren.title.length > 0 || drawnChanged) && atFit.current && fitted.current) { const lv = planNow()?.levels[level]; if (lv) ren.view = fitBox(ren, lv.id); }
    paint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.layers, props.highlightRoom, props.vga, props.version, props.design, session, level, props.title?.join('|'), props.peopleTicks, props.plan, props.compositeLevels?.join(',')]);

  // Animated flow: hold the clock and repaint on every tick while on.
  useEffect(() => {
    const ren = r.current, f = props.flow;
    if (!ren) return;
    if (!f || !props.flowOn) { ren.movement = EMPTY_MOVEMENT; paint(); return; }
    const sync = () => { if (r.current) { r.current.movement = f.overlay(); paint(); } };
    sync();
    const off = f.onTick(sync), release = holdVisible(f.clock, box.current);
    return () => { off(); release(); if (r.current) r.current.movement = EMPTY_MOVEMENT; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.flow, props.flowOn, session, level]);

  // Frame a finding on this level: its pin and members + FOCUS_PAD_M, ≤ FOCUS_MAX_K × fit, animated (R2F7a).
  useEffect(() => {
    const ren = r.current, f = props.focus, fv = fitScale();
    if (!ren || !f || !fv || !showsLevel(f.level)) return;
    animateTo(focusView([f.point, ...(f.extent ?? [])], ren.width, ren.height, fv.scale));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focus?.key]);

  // A changed callout gutter refits the plan (R3-FIX4d).
  useEffect(() => { if (fitted.current) fit(true); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [props.gutter]);

  // Fit on request ("Fit plan", Esc).
  // Not on mount: the first ResizeObserver fit sizes the canvas first (an animated fit at the default size would undo it).
  useEffect(() => { if (props.fitKey && fitted.current) fit(true); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [props.fitKey]);

  // Pointer: pan / zoom / click / hover (R2F1).
  useEffect(() => {
    const c = cv.current!;
    return attachPlanPointer(c, {
      view: () => r.current?.view ?? null,
      setView: (v) => { const ren = r.current; if (!ren) return; cancelAnimationFrame(anim.current); ren.view = v; paint(); },
      hit: (x, y) => (r.current ? hitAt(r.current.hits, x, y) : null),
      clickable: (x, y) => !!r.current?.roomAt(x, y),
      click: (x, y, hit, e) => {
        const ren = r.current; if (!ren) return;
        tipsRef.current.clearTip();
        // A "+N" chip only fans out (R5-FIX3): the event stops here, before any room pick under it.
        if (hit?.kind === 'cluster') {
          e?.stopPropagation();
          if (hit.key) { if (ren.expanded.has(hit.key)) ren.expanded.delete(hit.key); else { ren.expanded.clear(); ren.expanded.add(hit.key); } }
          tipsRef.current.setPop(null); ren.halo = null; paint();
          return;
        }
        const a = dispatchClick(hit, hit ? null : ren.roomInfo(x, y), x, y);
        const hadExpanded = ren.expanded.size > 0, hadHalo = !!ren.halo;
        ren.expanded.clear();
        // A Q2 gutter callout rings its circle while its popover is open (R5-FIX3).
        ren.halo = a.type === 'popover' && a.halo ? toWorld(ren.view, a.halo[0], a.halo[1]) : null;
        if (a.type === 'pick') { tipsRef.current.setPop(null); pickRef.current?.(a.id); }
        else if (a.type === 'popover') tipsRef.current.setPop({ title: a.title, lines: a.lines, x: a.x, y: a.y });
        else if (a.type === 'core') { tipsRef.current.setPop({ title: a.title, lines: a.lines, x: a.x, y: a.y }); coreRef.current?.(a.key); }
        else tipsRef.current.setPop(null);
        if (hadExpanded || hadHalo || ren.halo) paint();
      },
      hover: (x, y, hit) => {
        const ren = r.current; if (!ren) return;
        ren.hover = [x, y];
        tipsRef.current.hover(hit ? hit.text : ren.hoverText(x, y), x, y);
      },
      leave: () => { const ren = r.current; tipsRef.current.hover('', 0, 0); if (ren && ren.hover) ren.hover = null; },
      fit: () => fit(true),
      wheelHint: () => tipsRef.current.wheelHint(),
      panStart: () => { tipsRef.current.setPop(null); tipsRef.current.clearTip(); },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, level]);

  // Esc: close the popover, else fit (R2F7b).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.target as HTMLElement)?.closest?.('input, select, textarea')) return;
      if (tipsRef.current.pop) { tipsRef.current.setPop(null); if (r.current?.halo) { r.current.halo = null; paint(); } } else fit(true);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, level]);

  const lv = planNow()?.levels[level];
  // Corner label: the short floor name ("L1", "Parking"), never the Revit level id (owner 2026-11-06); '' = none.
  const floorLabel = props.label ?? (lv ? levelShort(lv.name, lv.id) : '');
  return (
    <div className="planview-outer">
      <div className="planview" style={{ height: props.height }}>
        <div className="planview-tl">
          <button className="fitbtn" onClick={() => fit(true)} title="Fit the whole level (Esc, double-click)">Fit plan</button>
          {floorLabel && <span className="planview-label">{floorLabel}</span>}
        </div>
        <div ref={box} className="planview-box"><canvas ref={cv} role="img" aria-label={lv ? `Plan of ${props.label || levelShort(lv.name, lv.id)}: ${planNow()?.rooms.filter((x) => showsLevel(x.level)).length ?? 0} rooms, ${planNow()?.targets.filter((x) => showsLevel(x.level) && x.type === 'desk').length ?? 0} desks. The findings list and the tables in the evidence drawer reach the same places by keyboard.` : 'plan'} /></div>
        <PlanTips t={tips} width={w} />
      </div>
      {/* The numbered room key under the title block (R5-FIX7): rooms whose name did not fit carry a number on the plan. */}
      {roomKey.count > 0 && <details className="roomkey" aria-label="rooms key">
        <summary>Room key · {roomKey.count} {roomKey.count === 1 ? 'space' : 'spaces'}</summary>
        <div>{roomKey.text}</div>
      </details>}
      {!!props.title?.length && <details className="drawing-details"><summary>Drawing details</summary><p>{props.title.join(' · ')}</p></details>}
    </div>
  );
}
