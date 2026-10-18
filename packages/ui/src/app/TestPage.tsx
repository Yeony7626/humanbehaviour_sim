// Render-gate page (`/?test=1&level=<id>&scale=<px/m>&origin=<ox>,<oy>`, spec §13 P6 `replay.rendered_position_equals_log_frame`).
// The view is fixed by the URL and never fitted: canvas CSS px = ((x − ox)·scale, (oy − y)·scale) from the canvas
// top-left, no CSS scaling, border or padding. `window.__bsim` drives the app's own worker, replay and renderer.
import { useEffect, useRef } from 'react';
import type { PartialRunConfig } from '@behavior-sim/sim-core';
import { PlanRenderer, TEST_LAYERS } from '../view/PlanRenderer';
import { levelBox, viewFromUrl } from '../view/transform';
import { browserSession, type RunSession } from './session';

export interface BsimHook {
  load(plan: unknown, config: PartialRunConfig): Promise<void>;
  seek(t_s: number): Promise<void>;
  frame(): ArrayLike<number>;
  setActorsVisible(on: boolean): Promise<void>;
}
declare global { interface Window { __bsim?: BsimHook } }

const nextPaint = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export function installHook(r: PlanRenderer, levelId: string): BsimHook {
  let session: RunSession | null = null;
  const hook: BsimHook = {
    async load(plan, config) {
      session?.dispose();
      session = browserSession('p6-test');
      r.session = session;
      await session.run(plan, config);
      const li = session.plan.levels.findIndex((l) => l.id === levelId);
      r.level = li < 0 ? 0 : li;
      // Canvas covers the level from the fixed origin with a 1 m margin (never moves the origin).
      const b = levelBox(session.plan, session.plan.levels[r.level].id), v = r.view;
      r.resize(Math.ceil((b.x1 - v.ox + 1) * v.scale), Math.ceil((v.oy - b.y0 + 1) * v.scale));
      r.render();
      await nextPaint();
    },
    async seek(t) {
      if (!session) throw new Error('__bsim.seek before load');
      await session.replay.seek(t);
      r.render();
      await nextPaint();
    },
    frame: () => r.drawn,
    async setActorsVisible(on) { r.layers = { ...r.layers, actors: on }; r.render(); await nextPaint(); },
  };
  window.__bsim = hook;
  return hook;
}

export function TestPage() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const parsed = viewFromUrl(window.location.search);
    const r = new PlanRenderer(ref.current!);
    r.layers = { ...TEST_LAYERS };
    r.scaleBar = false; // nothing that could sit under an actor mark (render gate)
    if (parsed) r.view = parsed.view;
    r.resize(800, 480);
    r.render();
    installHook(r, parsed?.level ?? '');
    return () => { delete window.__bsim; };
  }, []);
  return <canvas ref={ref} data-testid="plan-canvas" style={{ display: 'block', border: 0, padding: 0, margin: 0 }} />;
}
