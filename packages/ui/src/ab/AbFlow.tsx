// A/B flow side by side (P6 animated flow, owner 2026-10-19): plan A and plan B at one scale on one extent, the same
// flow window, the same width scales (max of both options) and one shared time-lapse clock, so equal volumes draw
// equally wide and both days play in step. Run-set windows (peak hour, whole day) are the N paired seeds; the
// time-lapse, trails and "so far" flows are each option's first seed. P6 visual review round 2: both panes pan and zoom
// together (drag, Ctrl + wheel, double-click = fit), hover any door for its numbers and click it for a popover (R2F1);
// at most 4 door labels per pane and a "drawn ≥ X/h" note (R2F4, R2F10c); room labels drawn after the flows.
// Round 3 (R3-FIX10): a "total | per 100 people who arrived" scale switch (per 100 by default), one shared width scale
// with an absolute clip floor (3 % of the shared top) instead of 10 % of A's top, "n links hidden (x % of crossings)"
// and the peak-vs-day line per pane.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Plan } from '@behavior-sim/sim-core';
import type { SeedSet } from '../app/design/seedSet';
import { FlowController } from '../app/flow/controller';
import { AnimClock } from '../app/flow/clock';
import { buildFlowSet, type FlowSet } from '../app/flow/model';
import { peakWindow } from '@behavior-sim/sim-core';
import { FlowBar, FlowClock, FlowLegend, useFlowState } from '../app/flow/FlowControls';
import { drawPlan, drawPlanLabels, drawWalls } from '../layers/plan';
import { calloutRects, calloutRooms, clipOf, drawMovement, drawPresence, hiddenLinks, minShareOf, movementHits } from '../layers/movement';
import { drawScaleBar, type Hit } from '../layers/design';
import { fitView, type Box, type View } from '../view/transform';
import { PLAN as PLAN_INK } from '../view/theme';
import { fmt } from '../charts/format';
import { dispatchClick, hitAt } from '../view/interact';
import { attachPlanPointer } from '../view/pointer';
import { PlanTips, usePlanTips } from '../view/PlanTips';

/** Clip floor of the A|B panes (R3-FIX10): 3 % of the shared top, the same absolute value in both panes. */
export const AB_FLOOR_SHARE = 0.03;
/** Keep B's window / layers equal to A's and both scales shared (the larger of A's and B's own scale tops); one
 *  absolute clip floor for both. */
function link(a: FlowController, b: FlowController) {
  const sync = () => {
    b.show = a.show; b.mode = a.mode; b.recording = false; // one shared stamp: pane A's canvas carries it when recording
    a.scaleOverride = null; b.scaleOverride = null;
    const sa = a.baseScale(), sb = b.baseScale();
    const ov = { flowMax: Math.max(sa.flowMax, sb.flowMax), ribbonMax: Math.max(sa.ribbonMax, sb.ribbonMax) };
    a.scaleOverride = ov; b.scaleOverride = ov;
    a.floor = b.floor = AB_FLOOR_SHARE * ov.flowMax;
    b.emit();
  };
  sync();
  return a.onState(sync);
}

/** One view shared by both panes (pan / zoom together); null = fit. */
class SharedView {
  v: View | null = null;
  private ls = new Set<() => void>();
  on(cb: () => void) { this.ls.add(cb); return () => { this.ls.delete(cb); }; }
  set(v: View | null) { this.v = v; for (const l of this.ls) l(); }
}

/** Door labels per A|B pane (R2F10c). */
export const AB_DOOR_LABELS = 4;

const meanOf = (v: readonly number[]) => { const f = v.filter(Number.isFinite); return f.length ? f.reduce((x, y) => x + y, 0) / f.length : NaN; };

export function AbFlow({ a, b, start_s, arrived }: { a: SeedSet; b: SeedSet; start_s: number; /** Distinct people who arrived per seed, A and B (R3-FIX3). */ arrived?: [readonly number[], readonly number[]] }) {
  const ctl = useMemo(() => {
    const clock = new AnimClock();
    // One peak hour for both options: the busiest 60 min of walking over all 2 × N runs.
    const mvs = (s: SeedSet) => s.runs.flatMap((r, i) => (r.movement ? [{ movement: r.movement, events: r.events, seed: s.seeds[i] }] : []));
    const all = [...mvs(a), ...mvs(b)], bin = all[0]?.movement.bin_s ?? 300;
    const pk = all.length ? peakWindow(all.map((r) => r.movement.walk), bin, 3600) : undefined;
    const setOf = (s: SeedSet): FlowSet | null => (s.plan && pk ? buildFlowSet(s.plan, mvs(s), mvs(s).map((r) => r.seed), pk) : s.flow);
    const mk = (s: SeedSet) => { const c = new FlowController(clock); c.update({ set: setOf(s), clockFlow: s.clockFlow, store: s.store, plan: s.plan }); return c; };
    const A = mk(a), B = mk(b);
    clock.set({ duration: Math.max(a.duration, b.duration), t: (a.flow?.peak.t0 ?? 0) + 1800 });
    return { A, B };
  }, [a, b]);
  // Scale switch (R3-FIX10): per 100 people who arrived by default, so a plan with three times the people does not
  // read three times as busy; totals one click away.
  const arrA = meanOf(arrived?.[0] ?? []), arrB = meanOf(arrived?.[1] ?? []), canNorm = arrA > 0 && arrB > 0;
  const [per, setPer] = useState<'total' | 'per100'>('per100');
  const perOn = per === 'per100' && canNorm;
  useEffect(() => {
    ctl.A.norm = perOn ? 100 / arrA : 1; ctl.B.norm = perOn ? 100 / arrB : 1;
    ctl.A.normLabel = ctl.B.normLabel = perOn ? ' per 100 arrived' : '';
    ctl.A.emit();
  }, [ctl, perOn, arrA, arrB]);
  useEffect(() => link(ctl.A, ctl.B), [ctl]);
  useFlowState(ctl.A);
  const lapse = ctl.A.mode === 'clock' || ctl.A.trailsShown();
  const shared = useMemo(() => new SharedView(), []);
  const levels = useMemo(() => [...new Set([...(a.plan?.levels ?? []), ...(b.plan?.levels ?? [])].map((l) => l.id))], [a, b]);
  const [level, setLevel] = useState(levels[0]);
  // One extent for both panes: the union of both plates on this level.
  const box = useMemo(() => {
    const bs = [a.plan, b.plan].filter((p): p is Plan => !!p && p.levels.some((l) => l.id === level)).map((p) => levelBoxOf(p, level));
    return bs.reduce((u, x) => ({ x0: Math.min(u.x0, x.x0), y0: Math.min(u.y0, x.y0), x1: Math.max(u.x1, x.x1), y1: Math.max(u.y1, x.y1) }));
  }, [a, b, level]);
  useEffect(() => shared.set(null), [shared, level]);
  if (!a.plan || !b.plan) return null;
  return (
    <section className="panel">
      <header className="row"><div><h3>Flow · A | B</h3><p className="sub">Same window (one peak hour for both: the busiest 60 min of walking over all runs of A and B), same width scale (the larger of A and B{perOn ? ', per 100 people who arrived' : ''}), one extent and one clock, so equal widths mean equal numbers of people; run-set windows over the {a.seeds.length} paired seeds.{lapse ? ` The time-lapse and trails shown now come from seed ${a.seeds[0]} of each option.` : ''}</p></div></header>
      <div className="abflow-bar"><FlowBar c={ctl.A} start_s={start_s} scope=".abflow" /><FlowClock c={ctl.A} start_s={start_s} inline />
        <span className="seg small" aria-label="flow scale" title={canNorm ? 'per 100 people who arrived compares the plans like with like; total shows the raw people' : 'per 100 needs the people-who-arrived count of both run sets'}>
          <button className={!perOn ? 'on' : ''} onClick={() => setPer('total')}>scale: total</button>
          <button className={perOn ? 'on' : ''} disabled={!canNorm} onClick={() => setPer('per100')}>per 100 people who arrived{!canNorm ? ' (needs both counts)' : ''}</button>
        </span></div>
      {levels.length > 1 && <div className="seg small">{levels.map((l) => <button key={l} className={level === l ? 'on' : ''} onClick={() => setLevel(l)}>{l}</button>)}</div>}
      <div className="abflow planwrap">
        <FlowPane title={`A · ${a.plan.id}${perOn ? ` · ${fmt(arrA, 0)} arrived` : ''}`} side="A" c={ctl.A} plan={a.plan} level={level} box={box} shared={shared} />
        <FlowPane title={`B · ${b.plan.id}${perOn ? ` · ${fmt(arrB, 0)} arrived` : ''}`} side="B" c={ctl.B} plan={b.plan} level={level} box={box} shared={shared} />
      </div>
      <p className="sub">drag = pan · Ctrl + wheel = zoom · double-click = fit (both panes together) · click a door for its numbers</p>
      <FlowLegend c={ctl.A} start_s={start_s} />
    </section>
  );
}

function levelBoxOf(plan: Plan, level: string): Box {
  const pts = plan.rooms.filter((r) => r.level === level).flatMap((r) => r.polygon);
  return { x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) };
}

function FlowPane({ title, side, c, plan, level, box, shared }: { title: string; side: string; c: FlowController; plan: Plan; level: string; box: Box; shared: SharedView }) {
  const cv = useRef<HTMLCanvasElement>(null), el = useRef<HTMLDivElement>(null);
  const hits = useRef<Hit[]>([]), view = useRef<View | null>(null);
  const tips = usePlanTips(), tipsRef = useRef(tips); tipsRef.current = tips;
  const [w, setW] = useState(600);
  const [note, setNote] = useState('');
  useEffect(() => {
    const canvas = cv.current, wrap = el.current;
    if (!canvas || !wrap) return;
    const li = plan.levels.findIndex((l) => l.id === level);
    let raf = 0;
    const paint = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        // A hidden tab (display: none) has no width: wait for the ResizeObserver to repaint when it shows.
        if (!wrap.clientWidth) return;
        const w = Math.max(200, wrap.clientWidth), h = Math.round(w * Math.min(1.1, (box.y1 - box.y0 + 4) / (box.x1 - box.x0 + 2))) + 30;
        const dpr = window.devicePixelRatio || 1;
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); canvas.style.width = `${w}px`; canvas.style.height = `${h}px`; setW(w); }
        const ctx = canvas.getContext('2d')!;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = PLAN_INK.background; ctx.fillRect(0, 0, w, h);
        const v = shared.v ?? fitView(box, w, h - 30, 1);
        view.current = v;
        if (li < 0) return;
        const ov = { ...c.overlay(), doorLabels: AB_DOOR_LABELS };
        drawPlan(ctx, v, plan, level, { labels: false, targets: false });
        if (ov.show.heat) drawPresence(ctx, v, level, ov);
        drawWalls(ctx, v, plan, level, { labels: false, targets: false });
        drawMovement(ctx, v, plan, li, ov);
        hits.current = [...movementHits];
        drawPlanLabels(ctx, v, plan, level, { priority: (id) => (calloutRooms.has(id) ? 1 : 0), avoid: [...calloutRects], halo: true });
        drawScaleBar(ctx, v, w, h);
        // Per pane (R3-FIX10): the absolute clip, how many links it hides and their share of the crossings; the ribbon
        // layer's own threshold in trips/day; the peak-vs-day line of this option.
        const thr = clipOf(ov, ov.view), hid = hiddenLinks(ov.view, thr), u = ov.view?.per === 'hour' ? '/h' : ov.view?.per === 'day' ? '/day' : ' so far';
        const rib = ov.show.ribbons && ov.scale.ribbonMax > 0 ? ` · ribbons drawn ≥ ${fmt(minShareOf(ov.ribbonView ?? null, ov.show) * ov.scale.ribbonMax, 1)} trips/day` : '';
        const pv = c.mode !== 'clock' ? c.peakVsDay() : null;
        const pk = pv && pv.peak > 0 ? ` · ${side}: ${pv.name || 'busiest link'} ${fmt(pv.peak, pv.peak < 10 ? 1 : 0)}/h at peak vs ${fmt(pv.dayMean, 1)}/h day mean` : '';
        const n = ov.view && ov.scale.flowMax > 0 ? `drawn ≥ ${fmt(thr, thr < 10 ? 1 : 0)}${u}${c.normLabel} · ${hid.n} link${hid.n === 1 ? '' : 's'} hidden (${fmt(100 * hid.share, 1)} % of crossings)${rib}${pk}` : '';
        setNote((x) => (x === n ? x : n));
      });
    };
    paint();
    const ro = new ResizeObserver(paint); ro.observe(wrap);
    const off = c.onTick(paint), release = c.clock.hold(), offV = shared.on(paint);
    const offP = attachPlanPointer(canvas, {
      view: () => view.current,
      setView: (v) => shared.set(v),
      hit: (x, y) => hitAt(hits.current, x, y),
      click: (x, y, hit) => {
        const a = dispatchClick(hit, null, x, y);
        if (a.type === 'popover') tipsRef.current.setPop({ title: a.title, lines: a.lines, x: a.x, y: a.y }); else tipsRef.current.setPop(null);
      },
      hover: (x, y, hit) => tipsRef.current.hover(hit?.text ?? '', x, y),
      leave: () => tipsRef.current.hover('', 0, 0),
      fit: () => shared.set(null),
      wheelHint: () => tipsRef.current.wheelHint(),
      panStart: () => tipsRef.current.setPop(null),
    });
    return () => { off(); offV(); offP(); release(); ro.disconnect(); cancelAnimationFrame(raf); };
  }, [c, plan, level, box, shared]);
  return <div className="pane planpane" ref={el}><div className="pane-title">{title}{note && <span className="muted"> · {note}</span>}</div><div className="pane-canvas"><canvas ref={cv} /><PlanTips t={tips} width={w} /></div></div>;
}
