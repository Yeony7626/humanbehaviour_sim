// P6 visual review round 2 (coding agent, not a gate file): click vs drag and the hit dispatch of the plan canvas
// (R2F1), the flow controller's one-unit scale and the switch to "so far" on scrub (R2F3), screen-px line widths (R2F4),
// the dwell field with own-desk sitting left out (R2F5), finding focus framing (R2F7a), the progress ETA (R2F2), the
// callout placer and plain-language names (R2F10).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPlan, type Plan } from '@behavior-sim/sim-core';
import { CLICK_TOL_PX, dispatchClick, hitAt, isClick } from '../src/view/interact';
import type { Hit } from '../src/layers/design';
import { FlowController, dayPerHour } from '../src/app/flow/controller';
import type { ClockFlow, FlowSet, FlowView } from '../src/app/flow/model';
import { crossingsUnit, doorGeom, lineAlpha, lineWidthPx, LINE_MAX_PX, LINE_MIN_PX, placeCallout } from '../src/layers/movement';
import { dwellField, dwellU } from '../src/layers/heatmap';
import { focusView, FOCUS_MAX_K } from '../src/view/PlanView';
import { etaMin } from '../src/app/RunProgress';
import { codeRuns, roomList } from '../src/app/names';
import { elementName } from '../src/app/design/model';
import { sideOf } from '../src/app/design/findings';
import { durText } from '../src/app/flow/FlowControls';

const plan = (name: string) => loadPlan(JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${name}.json`, import.meta.url), 'utf8'))) as Plan;

describe('R2F1 plan clicks', () => {
  it('click.threshold_vs_drag', () => {
    expect(CLICK_TOL_PX).toBe(4);
    expect(isClick([10, 10], [10, 10])).toBe(true);
    expect(isClick([10, 10], [13, 10])).toBe(true);
    expect(isClick([10, 10], [12.8, 12.8])).toBe(true); // 3.96 px
    expect(isClick([10, 10], [14, 13])).toBe(false); // 5 px: a pan
    expect(isClick([0, 0], [0, 4.01])).toBe(false);
  });

  it('click.hit_dispatch', () => {
    const pin: Hit = { x: 100, y: 100, r: 11, text: '#1 Q1 · far desks', kind: 'pin', ids: ['core-far-L02'] };
    const cluster: Hit = { x: 200, y: 100, r: 14, text: '#2 …\n#5 …', kind: 'cluster', key: 'pinch-x', ids: ['pinch-x', 'pinch-y'] };
    const door: Hit = { x: 300, y: 100, r: 10, text: 'D-03 · WC door · 0.84 m clear · into WC 12 · out 11 crossings/h', kind: 'door', lines: ['D-03 · WC door · 0.84 m clear', 'into WC 12 · out 11 crossings/h', '0.5 p/min/m of clear width'] };
    const el: Hit = { x: 400, y: 100, r: 9, text: 'lift', kind: 'element', lines: ['Lift bank A–B', '120 waits/day', '900 ± 40 p·s lost per day'] };
    const hits = [pin, cluster, door, el];
    // Nearest covering hit wins; outside every radius = none.
    expect(hitAt(hits, 104, 103)).toBe(pin);
    expect(hitAt(hits, 150, 100)).toBeNull();
    // A later (topmost) hit wins a tie.
    const top: Hit = { ...pin, ids: ['other'] };
    expect(hitAt([pin, top], 100, 100)).toBe(top);
    expect(dispatchClick(pin, null, 100, 100)).toEqual({ type: 'pick', id: 'core-far-L02' });
    expect(dispatchClick(cluster, null, 200, 100)).toEqual({ type: 'toggleCluster', key: 'pinch-x' });
    expect(dispatchClick(door, null, 0, 0)).toEqual({ type: 'popover', title: 'D-03 · WC door · 0.84 m clear', lines: ['into WC 12 · out 11 crossings/h', '0.5 p/min/m of clear width'], x: 300, y: 100 });
    expect(dispatchClick(el, null, 0, 0)).toMatchObject({ type: 'popover', title: 'Lift bank A–B' });
    const room = { title: 'Café', lines: ['cafe-kitchen · 120 m²', 'peak occupancy 30 ± 2 people · capacity 40'] };
    expect(dispatchClick(null, room, 50, 60)).toEqual({ type: 'popover', title: 'Café', lines: room.lines, x: 50, y: 60 });
    expect(dispatchClick(null, null, 50, 60)).toEqual({ type: 'none' });
  });
});

// --- Flow controller -------------------------------------------------------------------------------------------
const stat = (mean: number) => ({ n: 5, mean, sd: 1, ci: 2, exact: false });
function view(window: 'peak' | 'day', t0: number, t1: number, counts: number[], doors: [string, number, number][]): FlowView {
  const n = counts.length;
  return {
    window, t0, t1, per: window === 'peak' ? 'hour' : 'day', n: 5, seeds: [1, 2, 3, 4, 5],
    levels: [{ id: 'L00', x0: 0, y0: 0, cols: n, rows: 1, cell: 2, counts, dir: new Float32Array(n * 2), pos: new Float32Array(n * 2), tot: new Float32Array(n) }],
    doors: new Map(doors.map(([id, ab, ba]) => [id, { ab: stat(ab), ba: stat(ba) }])), ribbons: [],
    flowMax: Math.max(...counts, ...doors.flatMap((d) => [d[1], d[2]])), ribbonMax: 0,
  };
}

describe('R2F3 flow controller', () => {
  // Peak hour: busiest link 30 people/h; whole day 12 h: busiest link 120 people/day = 10 people/h.
  const peak = view('peak', 3600 * 5, 3600 * 6, [30, 6], [['d1', 20, 10]]);
  const day = view('day', 0, 12 * 3600, [120, 24], [['d1', 96, 48]]);
  const set: FlowSet = { n: 5, seeds: [1, 2, 3, 4, 5], cell_m: 2, bin_s: 300, peak: { t0: peak.t0, t1: peak.t1 }, views: { peak, day } };

  it('flow.scale_one_unit_peak_and_day', () => {
    const c = new FlowController();
    c.update({ set });
    expect(c.scale().flowMax).toBe(30);
    c.update({ mode: 'day' });
    // The whole day is drawn in people per hour (day ÷ 12 h) on the peak hour's scale top, so the peak reads heavier.
    expect(c.scale().flowMax).toBe(30);
    const v = c.view()!;
    expect(v.per).toBe('hour');
    expect(v.levels[0].counts[0]).toBeCloseTo(10, 9);
    expect(v.doors.get('d1')!.ab.mean).toBeCloseTo(8, 9);
    expect(v.doors.get('d1')!.ab.ci).toBeCloseTo(2 / 12, 9);
    expect(v.flowMax).toBeCloseTo(10, 9);
    expect(crossingsUnit(v)).toBe('crossings/h (day mean)');
    expect(crossingsUnit(peak)).toBe('crossings/h');
    expect(dayPerHour(day)).toBe(dayPerHour(day)); // memoised
    // Ribbons stay trips/day (the whole-day view).
    expect(c.ribbonView()).toBe(day);
    const pv = c.peakVsDay()!;
    expect(pv.share).toBeCloseTo(30 / 144, 9);
    expect(pv.peak).toBe(30);
    expect(pv.dayMean).toBeCloseTo(10, 9);
    // A comparison override still wins.
    c.update({ scaleOverride: { flowMax: 50, ribbonMax: 1 } });
    expect(c.scale().flowMax).toBe(50);
    expect(c.baseScale().flowMax).toBe(30);
  });

  it('flow.scrub_switches_to_so_far', () => {
    const c = new FlowController();
    const fake = { seed: 1, full: { flowMax: 300, ribbonMax: 0 }, at: () => ({ ...peak, window: 'clock', per: 'so far' }) } as unknown as ClockFlow;
    c.update({ set });
    // Without the replay seed's flows there is no "so far": no switch.
    expect(c.scrub(100)).toBe(false);
    expect(c.mode).toBe('peak');
    c.update({ clockFlow: fake });
    expect(c.scrub(200)).toBe(true);
    expect(c.mode).toBe('clock');
    expect(c.clock.t).toBe(200);
    expect(c.scrub(300)).toBe(false); // already "so far"
    expect(c.scale().flowMax).toBe(300);
    // Heat only in "so far"; play never starts without a trajectory store.
    c.update({ mode: 'peak' });
    c.setShow({ heat: true });
    expect(c.overlay().show.heat).toBe(false);
    expect(c.play(true)).toBe(false);
    expect(c.clock.playing).toBe(false);
    // Trail length label from the speed actually in use.
    c.clock.set({ speed: 300 });
    // Round 4 (R4-FIX10c) replaces 1.5 s: at 300× the trails cover at least 4 s of wall time.
    expect(c.trailS()).toBe(1200);
    expect(durText(c.trailS())).toBe('20 min');
    c.clock.set({ speed: 10 });
    expect(durText(c.trailS())).toBe('20 s');
  });
});

describe('R2F4 line widths', () => {
  it('lines.screen_px_sqrt_scale', () => {
    expect(lineWidthPx(0)).toBe(LINE_MIN_PX);
    expect(lineWidthPx(1)).toBe(LINE_MAX_PX);
    expect(lineWidthPx(0.25)).toBeCloseTo(1.5 + 8.5 * 0.5, 9);
    expect(lineWidthPx(4)).toBe(LINE_MAX_PX); // clamped
    expect(lineAlpha(0)).toBeGreaterThanOrEqual(0.6);
    expect(lineAlpha(1)).toBe(1);
  });
});

describe('R2F5 dwell field', () => {
  // 10 × 10 m floor on 0.25 m cells; one desk at (2, 2) with 8 h of sitting; a café area (6–9 m) with 2 h spread over
  // 3 × 3 m; a corridor strip with a little standing.
  const meta = { x0: 0, y0: 0, cell: 0.25, cols: 40, rows: 40 };
  const sec = new Float64Array(40 * 40);
  const at = (x: number, y: number) => Math.floor(y / 0.25) * 40 + Math.floor(x / 0.25);
  sec[at(2.1, 2.1)] = 8 * 3600;
  for (let x = 6; x < 9; x += 0.25) for (let y = 6; y < 9; y += 0.25) sec[at(x + 0.1, y + 0.1)] = 7200 / 144;
  for (let x = 0; x < 10; x += 0.25) sec[at(x + 0.1, 4.6)] += 30;
  const floor = [[[0, 0], [10, 0], [10, 10], [0, 10]] as [number, number][]];

  it('dwell.cafe_and_corridor_visible_with_desks_left_out', () => {
    const ex = dwellField(meta, sec, [[2.1, 2.1]], floor, true);
    expect(ex.g.cell).toBe(1);
    // Hours per 1 m cell: café 2 h over 9 cells.
    const cafe = ex.values[7 * ex.g.cols + 7];
    expect(cafe).toBeCloseTo(2 / 9, 6);
    expect(ex.values[2 * ex.g.cols + 2]).toBe(0); // own desk left out
    expect(dwellU(cafe, ex.max)).toBeGreaterThan(0.6); // clearly coloured
    const corridor = ex.values[4 * ex.g.cols + 3];
    expect(dwellU(corridor, ex.max)).toBeGreaterThan(0.25);
    expect(ex.hot!.value).toBeCloseTo(cafe, 6);
    expect(ex.faint).toBe(false);
    // With the desk kept, the desk is the top and the café drops near the bottom of the ramp: the round-1 blank field.
    const all = dwellField(meta, sec, [[2.1, 2.1]], floor, false);
    expect(all.values[2 * all.g.cols + 2]).toBeCloseTo(8, 6);
    expect(dwellU(cafe, Math.max(all.max, 8))).toBeLessThan(0.2);
  });
});

describe('R2F7 focus', () => {
  it('focus.frames_members_capped', () => {
    // Fit scale 10 px/m on a 600 × 400 canvas; a group 4 m wide: frame + 3 m each side = 10 m → 60 px/m, capped at 25.
    const v = focusView([[50, 50], [54, 50], [52, 51]], 600, 400, 10);
    expect(v.scale).toBe(FOCUS_MAX_K * 10);
    expect(v.ox + 300 / v.scale).toBeCloseTo(52, 9);
    expect(v.oy - 200 / v.scale).toBeCloseTo(50.5, 9);
    // A wide group is framed whole (never below the fit scale).
    const w = focusView([[0, 0], [100, 0]], 600, 400, 10);
    expect(w.scale).toBe(10);
  });
});

describe('R2F2 progress', () => {
  it('progress.eta_from_elapsed_over_progress', () => {
    expect(etaMin(60_000, 0.25)).toBeCloseTo(3, 9);
    expect(etaMin(60_000, 1)).toBe(0);
    expect(Number.isNaN(etaMin(1000, 0))).toBe(true);
  });
});

describe('R2F10 labels and names', () => {
  it('callout.eight_candidates_then_margin', () => {
    const W = 400, H = 300, m = { y: 40 };
    // Free: right-above the anchor.
    expect(placeCallout([100, 100], 80, 30, W, H, [], m)).toEqual({ box: [112, 66, 192, 96], leader: false });
    // Right side taken: goes to another candidate, still no leader.
    const r = placeCallout([100, 100], 80, 30, W, H, [[105, 40, 220, 160]], m);
    expect(r.leader).toBe(false);
    expect(r.box[2] <= 105 || r.box[0] >= 220 || r.box[3] <= 40 || r.box[1] >= 160).toBe(true);
    // Everything around taken: the margin column with a leader.
    const all = placeCallout([100, 100], 80, 30, W, H, [[0, 0, 300, 300]], m);
    expect(all.leader).toBe(true);
    expect(all.box[0]).toBe(W - 80 - 6);
  });

  it('names.zones_doors_sides', () => {
    expect(codeRuns(['N4', 'N5', 'E1', 'E2', 'E3'])).toBe('N4–N5, E1–E3');
    const po = plan('arch540-a-private-offices');
    const ids = po.rooms.filter((r) => /east wing north/.test(r.label ?? '') && /Office (N4|N5|E1|E2|E3)\b/.test(r.label ?? '')).map((r) => r.id);
    expect(roomList(po, ids)).toBe('5 private offices in the east wing north: N4–N5, E1–E3');
    const bench = plan('arch540-b-open-benching');
    expect(elementName(bench, { id: 'L02-d-wc-women-n', kind: 'door', label: 'door L02-d-wc-women-n' })).toBe("Women's WC door"); // one room name everywhere (R4-FIX9a)
    const g = doorGeom(bench).get('L02-d-wc-women-n')!;
    expect(g.name).toBe("Women's WC");
    expect(g.code).toMatch(/^D-\d\d$/);
    // Plain sides: no "+x" or "plan frame" in the lever text.
    const lv = bench.levels[0].id, pts = bench.rooms.filter((r) => r.level === lv).flatMap((r) => r.polygon);
    const x1 = Math.max(...pts.map((p) => p[0])), y = (Math.min(...pts.map((p) => p[1])) + Math.max(...pts.map((p) => p[1]))) / 2;
    const side = sideOf(bench, lv, [x1 - 1, y]);
    expect(side).toMatch(/^east end of the /);
    expect(side).not.toMatch(/\+x|plan frame/);
  });
});
