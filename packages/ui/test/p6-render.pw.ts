// Phase 6 gate — render check (spec §13 P6 `replay.rendered_position_equals_log_frame`: 10 sampled frames, ≤ 0.5 px;
// §12 rendered position vs log ≤ 0.5 px). Playwright in the installed Chrome; run `npm run test:render -w packages/ui`
// (playwright.config.ts starts the Vite dev server). Written by the test agent (gate-author) before the build; the coding
// agent may not edit this file.
//
// The expected pixel of every actor is computed here from the continuous log frame and a view transform fixed by the URL
// (fixtures/replay/p6-render.json), never read back from the app; the drawn position is measured from canvas pixels.
//
// UI contract the test assumes (assumption A, see the gate-author report):
//   URL `/?test=1&level=<level id>&scale=<px per m>&origin=<ox>,<oy>`: the plan canvas shows that level with
//     canvas CSS px = ((x − ox) × scale, (oy − y) × scale), measured from the canvas element's top-left (no CSS scaling,
//     border or padding on the canvas). The canvas carries `data-testid="plan-canvas"`.
//   window.__bsim (installed at least when the URL has test=1):
//     load(plan: unknown, config: PartialRunConfig): Promise<void> — runs the run through the app's own worker and
//       replay (spec §3) and resolves when the run is done and its frames are in the replay;
//     seek(t_s: number): Promise<void> — replay seek (paused); resolves after the frame at the playhead is painted;
//     frame(): ArrayLike<number> — the frame currently drawn (§3.1 layout);
//     setActorsVisible(on: boolean): Promise<void> — shows / hides the actor layer only; resolves after the repaint.
//   Actor marks are point-symmetric about the actor position (disc or ring), opaque, radius < 21 px at this scale.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { createSim, loadPlan, type PartialRunConfig, type Plan } from '@behavior-sim/sim-core';

interface BsimHook {
  load(plan: unknown, config: PartialRunConfig): Promise<void>;
  seek(t_s: number): Promise<void>;
  frame(): ArrayLike<number>;
  setActorsVisible(on: boolean): Promise<void>;
}
declare global { interface Window { __bsim?: BsimHook } }

const fx = JSON.parse(readFileSync(new URL('../../../fixtures/replay/p6-render.json', import.meta.url), 'utf8'));
const raw = JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${fx.plan}.json`, import.meta.url), 'utf8'));
const config = fx.config as PartialRunConfig;
const view = fx.meta.view as { level: string; level_index: number; scale_px_per_m: number; origin_m: [number, number] };
const el = fx.meta.eligible as { min_sep_m: number; edge_clear_m: number; point_clear_m: number; label_clear_m: number; samples: number };
const px = fx.meta.pixel as { diff_threshold: number; window_px: number; min_mark_px: number };
type Pt = [number, number];

const toScreen = ([x, y]: Pt): Pt => [(x - view.origin_m[0]) * view.scale_px_per_m, (view.origin_m[1] - y) * view.scale_px_per_m];
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function segDist(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const u = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return dist(p, [a[0] + u * dx, a[1] + u * dy]);
}

test('replay.rendered_position_equals_log_frame', async ({ page }) => {
  // Continuous log, in process.
  const plan = loadPlan(raw) as Plan;
  const sim = createSim(plan, config, { run_id: 'p6-render' });
  while (!sim.done) sim.step();
  const M = sim.max_actors, stride = sim.frame_stride;
  const frameAt = (i: number) => sim.log.frames.subarray(i * stride, (i + 1) * stride);

  // Geometry the actor marks must stay clear of (fixture meta.eligible).
  const rooms = plan.rooms.filter((r) => r.level === view.level);
  const edges: [Pt, Pt][] = rooms.flatMap((r) => r.polygon.map((p, i) => [p as Pt, r.polygon[(i + 1) % r.polygon.length] as Pt] as [Pt, Pt]));
  const points: Pt[] = [
    ...plan.targets.filter((t) => t.level === view.level).map((t) => t.point as Pt),
    ...plan.vertical_links.flatMap((v) => v.stops.filter((s) => s.level === view.level).map((s) => s.point as Pt)),
  ];
  const labels: Pt[] = rooms.map((r) => [r.polygon.reduce((s, p) => s + p[0], 0) / r.polygon.length, r.polygon.reduce((s, p) => s + p[1], 0) / r.polygon.length]);

  /** Actors checked in frame i: [id, world position]. */
  function checked(i: number): [number, Pt][] {
    const f = frameAt(i), on: [number, Pt, number][] = [];
    for (let id = 0; id < M; id++) {
      const o = 2 + 6 * id;
      if (f[o + 5] !== 0 && f[o + 2] === view.level_index) on.push([id, [f[o], f[o + 1]], f[o + 5]]);
    }
    return on.filter(([id, p, state]) =>
      state >= 1 && state <= 3 &&
      on.every(([j, q]) => j === id || dist(p, q) >= el.min_sep_m) &&
      edges.every(([a, b]) => segDist(p, a, b) >= el.edge_clear_m) &&
      points.every((q) => dist(p, q) >= el.point_clear_m) &&
      labels.every((q) => dist(p, q) >= el.label_clear_m),
    ).map(([id, p]) => [id, p]);
  }
  const eligible = Array.from({ length: sim.log.count }, (_, i) => i).filter((i) => checked(i).length > 0);
  expect(eligible.length, 'fixture: enough eligible frames for 10 samples').toBeGreaterThanOrEqual(el.samples);
  const samples = Array.from({ length: el.samples }, (_, k) => eligible[Math.floor(((k + 0.5) * eligible.length) / el.samples)]);

  // The app, with the view fixed by the URL.
  await page.goto(fx.meta.url);
  await page.waitForFunction(() => !!window.__bsim, undefined, { timeout: 30_000 });
  await page.evaluate(([p, c]) => window.__bsim!.load(p, c as PartialRunConfig), [raw, config] as const);
  const canvas = page.getByTestId('plan-canvas');
  const box = await canvas.boundingBox();
  expect(box, 'plan canvas present').not.toBeNull();
  expect(box!.width, 'canvas covers L00 at the fixed scale (hand calc)').toBeGreaterThanOrEqual(768);
  expect(box!.height, 'canvas covers L00 at the fixed scale (hand calc)').toBeGreaterThanOrEqual(432);
  const paint = () => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

  let nChecked = 0;
  for (const i of samples) {
    const t = i * sim.config.run.record_every_steps * sim.dt;
    await page.evaluate((ts) => window.__bsim!.seek(ts), t);
    await paint();

    // The frame on screen is the log frame at that time (value-equal; NaN = inactive).
    const shown = await page.evaluate(() => Array.from(window.__bsim!.frame()));
    const want = Array.from(frameAt(i));
    expect(shown.length, `t=${t}: drawn frame length`).toBe(want.length);
    const bad = want.findIndex((v, k) => !Object.is(v, shown[k]));
    expect(bad, `t=${t}: drawn frame = log frame ${i} (first differing float index, −1 = none)`).toBe(-1);

    // Measure where each checked actor is drawn: actor layer shown vs hidden at the same playhead.
    await page.evaluate(() => window.__bsim!.setActorsVisible(true)); await paint();
    const on = (await canvas.screenshot()).toString('base64');
    await page.evaluate(() => window.__bsim!.setActorsVisible(false)); await paint();
    const off = (await canvas.screenshot()).toString('base64');
    await page.evaluate(() => window.__bsim!.setActorsVisible(true));

    const actors = checked(i);
    const expected = actors.map(([, p]) => toScreen(p));
    const marks = await page.evaluate(async ({ on, off, pts, thr, R }) => {
      const decode = async (b64: string) => {
        const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d')!;
        g.drawImage(bmp, 0, 0);
        return g.getImageData(0, 0, bmp.width, bmp.height);
      };
      const A = await decode(on), B = await decode(off);
      if (A.width !== B.width || A.height !== B.height) return null;
      return pts.map(([ex, ey]) => {
        let n = 0, sx = 0, sy = 0;
        for (let y = Math.max(0, Math.floor(ey - R)); y <= Math.min(A.height - 1, Math.ceil(ey + R)); y++)
          for (let x = Math.max(0, Math.floor(ex - R)); x <= Math.min(A.width - 1, Math.ceil(ex + R)); x++) {
            if ((x + 0.5 - ex) ** 2 + (y + 0.5 - ey) ** 2 > R * R) continue;
            const o = 4 * (y * A.width + x);
            const d = Math.abs(A.data[o] - B.data[o]) + Math.abs(A.data[o + 1] - B.data[o + 1]) + Math.abs(A.data[o + 2] - B.data[o + 2]);
            if (d > thr) { n++; sx += x + 0.5; sy += y + 0.5; }
          }
        return { n, cx: n ? sx / n : NaN, cy: n ? sy / n : NaN };
      });
    }, { on, off, pts: expected, thr: px.diff_threshold, R: px.window_px });
    expect(marks, `t=${t}: shown and hidden screenshots have the same size`).not.toBeNull();

    actors.forEach(([id, p], k) => {
      const [ex, ey] = expected[k], m = marks![k];
      const label = `t=${t} actor ${id} at (${p[0].toFixed(3)}, ${p[1].toFixed(3)}) m → expected (${ex.toFixed(2)}, ${ey.toFixed(2)}) px`;
      expect(m.n, `${label}: a mark is drawn (${m.n} px)`).toBeGreaterThanOrEqual(px.min_mark_px);
      const err = Math.hypot(m.cx - ex, m.cy - ey);
      expect(err, `${label}: drawn at (${m.cx.toFixed(2)}, ${m.cy.toFixed(2)}) px, error ${err.toFixed(3)} px`).toBeLessThanOrEqual(0.5);
      nChecked++;
    });
  }
  expect(nChecked, 'actor positions checked over the 10 sampled frames').toBeGreaterThanOrEqual(el.samples);
});
