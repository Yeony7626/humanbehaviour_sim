// A/B flow side by side (P6 animated flow, owner 2026-10-19): plan A and plan B at one scale on one extent, the same
// flow window, the same width scales (max of both options) and one shared time-lapse clock, so equal volumes draw
// equally wide and both days play in step. Run-set windows (peak hour, whole day) are the N paired seeds; the
// time-lapse, trails and "so far" flows are each option's first seed.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Plan } from '@behavior-sim/sim-core';
import type { SeedSet } from '../app/design/seedSet';
import { FlowController } from '../app/flow/controller';
import { AnimClock } from '../app/flow/clock';
import { buildFlowSet, sharedMax, type FlowSet } from '../app/flow/model';
import { peakWindow } from '@behavior-sim/sim-core';
import { FlowBar, FlowClock, FlowLegend } from '../app/flow/FlowControls';
import { drawPlan, drawWalls } from '../layers/plan';
import { drawMovement, drawPresence } from '../layers/movement';
import { drawScaleBar } from '../layers/design';
import { fitView, levelBox, type Box } from '../view/transform';
import { PLAN as PLAN_INK } from '../view/theme';

/** Keep B's window / layers equal to A's and both scales shared. */
function link(a: FlowController, b: FlowController) {
  const sync = () => {
    b.show = a.show; b.mode = a.mode; b.recording = false; // one shared stamp: pane A's canvas carries it when recording
    const m = a.mode;
    const ov = m === 'clock' ? { flowMax: Math.max(a.clockFlow?.full.flowMax ?? 0, b.clockFlow?.full.flowMax ?? 0), ribbonMax: Math.max(a.clockFlow?.full.ribbonMax ?? 0, b.clockFlow?.full.ribbonMax ?? 0) }
      : sharedMax(a.set?.views[m], b.set?.views[m]);
    a.scaleOverride = ov; b.scaleOverride = ov;
    b.emit();
  };
  sync();
  return a.onState(sync);
}

export function AbFlow({ a, b, start_s }: { a: SeedSet; b: SeedSet; start_s: number }) {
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
  useEffect(() => link(ctl.A, ctl.B), [ctl]);
  const levels = useMemo(() => [...new Set([...(a.plan?.levels ?? []), ...(b.plan?.levels ?? [])].map((l) => l.id))], [a, b]);
  const [level, setLevel] = useState(levels[0]);
  // One extent for both panes: the union of both plates on this level.
  const box = useMemo(() => {
    const bs = [a.plan, b.plan].filter((p): p is Plan => !!p && p.levels.some((l) => l.id === level)).map((p) => levelBox(p, level));
    return bs.reduce((u, x) => ({ x0: Math.min(u.x0, x.x0), y0: Math.min(u.y0, x.y0), x1: Math.max(u.x1, x.x1), y1: Math.max(u.y1, x.y1) }));
  }, [a, b, level]);
  if (!a.plan || !b.plan) return null;
  return (
    <section className="panel">
      <header className="row"><div><h3>Flow · A | B</h3><p className="sub">Same window (one peak hour for both: the busiest 60 min of walking over all runs of A and B), same width scales (the larger of A and B), one extent and one clock; run-set windows over the {a.seeds.length} paired seeds, time-lapse and trails from seed {a.seeds[0]} of each option.</p></div></header>
      <div className="abflow-bar"><FlowBar c={ctl.A} start_s={start_s} scope=".abflow" /><FlowClock c={ctl.A} start_s={start_s} inline /></div>
      {levels.length > 1 && <div className="seg small">{levels.map((l) => <button key={l} className={level === l ? 'on' : ''} onClick={() => setLevel(l)}>{l}</button>)}</div>}
      <div className="abflow planwrap">
        <FlowPane title={`A · ${a.plan.id}`} c={ctl.A} plan={a.plan} level={level} box={box} />
        <FlowPane title={`B · ${b.plan.id}`} c={ctl.B} plan={b.plan} level={level} box={box} />
      </div>
      <FlowLegend c={ctl.A} start_s={start_s} />
    </section>
  );
}

function FlowPane({ title, c, plan, level, box }: { title: string; c: FlowController; plan: Plan; level: string; box: Box }) {
  const cv = useRef<HTMLCanvasElement>(null), el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const canvas = cv.current, wrap = el.current;
    if (!canvas || !wrap) return;
    const li = plan.levels.findIndex((l) => l.id === level);
    let raf = 0;
    const paint = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const w = Math.max(200, wrap.clientWidth), h = Math.round(w * Math.min(1.1, (box.y1 - box.y0 + 4) / (box.x1 - box.x0 + 2))) + 30;
        const dpr = window.devicePixelRatio || 1;
        if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); canvas.style.width = `${w}px`; canvas.style.height = `${h}px`; }
        const ctx = canvas.getContext('2d')!;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = PLAN_INK.background; ctx.fillRect(0, 0, w, h);
        const v = fitView(box, w, h - 30, 1);
        if (li < 0) return;
        const ov = c.overlay();
        drawPlan(ctx, v, plan, level, { labels: false, targets: false });
        if (ov.show.heat) drawPresence(ctx, v, level, ov);
        drawWalls(ctx, v, plan, level, { labels: true, targets: false });
        drawMovement(ctx, v, plan, li, ov);
        drawScaleBar(ctx, v, w, h);
      });
    };
    paint();
    const off = c.onTick(paint), release = c.clock.hold();
    return () => { off(); release(); cancelAnimationFrame(raf); };
  }, [c, plan, level, box]);
  return <div className="pane" ref={el}><div className="pane-title">{title}</div><canvas ref={cv} /></div>;
}
