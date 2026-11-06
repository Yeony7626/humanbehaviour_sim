// @vitest-environment jsdom
// P6 visual review round 4 (coding agent, not a gate file): greyed-label clicks that stay on (R4-FIX1a), one rounding
// rule (R4-FIX6c), the scorecard tally (R4-FIX6e), door rates never per 100 and every scaled count labelled (R4-FIX5),
// one room name with wing codes and wrapped callouts (R4-FIX9), delta-map labels and the largest difference (R4-FIX7),
// smoothed routes that never cross a wall (R4-FIX10), one busiest (R4-FIX4a), the PNG standard scale (R4-FIX8b).
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { loadPlan, SECTORS, type Plan, type TrajectoryStore } from '@behavior-sim/sim-core';
import { FlowBar } from '../src/app/flow/FlowControls';
import { FlowController, scaleView } from '../src/app/flow/controller';
import type { ClockFlow, FlowLevelView, FlowSet, FlowView } from '../src/app/flow/model';
import { WakeLabel } from '../src/app/WakeLabel';
import { fmtStat } from '../src/app/design/stats';
import { questionTally, labelledAreas, largestText } from '../src/ab/AbView';
import { calloutLines, crossesWall, doorGeom, doorLines, drawnAlpha, dashPxPerS, flowRoutes, smoothRoute, wallIndex, wrapName, LINE_ALPHA_MAX } from '../src/layers/movement';
import { roomLabel, displayName } from '../src/app/names';
import { busiest } from '../src/app/flow/links';
import { pinLabel, andList } from '../src/app/design/findings';
import { standardScale } from '../src/layers/design';
import { metricDefs } from '../src/app/design/model';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// Base URL held in a variable: under the jsdom environment Vite rewrites `new URL(literal, import.meta.url)`.
const HERE = import.meta.url;
const fixture = (name: string) => loadPlan(JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${name}.json`, HERE), 'utf8'))) as Plan;

const st = (mean: number) => ({ n: 5, mean, sd: 1, ci: 2, exact: false });
function lv(counts: number[]): FlowLevelView {
  const n = counts.length;
  return { id: 'L00', x0: 0, y0: 0, cols: n, rows: 1, cell: 2, counts, dir: new Float32Array(n * 2), pos: new Float32Array(n * 2), tot: new Float32Array(n) };
}
function view(window: 'peak' | 'day', t0: number, t1: number, counts: number[], doors: [string, number, number][]): FlowView {
  return { window, t0, t1, per: window === 'peak' ? 'hour' : 'day', n: 5, seeds: [1, 2, 3, 4, 5], levels: [lv(counts)],
    doors: new Map(doors.map(([id, ab, ba]) => [id, { ab: st(ab), ba: st(ba) }])), ribbons: [], flowMax: Math.max(...counts, ...doors.flatMap((d) => [d[1], d[2]])), ribbonMax: 0 };
}
const peak = view('peak', 3600 * 5, 3600 * 6, [30, 6], [['d1', 40, 10]]);
const day = view('day', 0, 12 * 3600, [120, 240], [['d1', 96, 48]]);
const set: FlowSet = { n: 5, seeds: [1, 2, 3, 4, 5], cell_m: 2, bin_s: 300, peak: { t0: peak.t0, t1: peak.t1 }, views: { peak, day } };

// --- R4-FIX1a: a greyed label's click switches and the layer stays on -------------------------------------------------
let container: HTMLDivElement | null = null;
afterEach(() => { container?.remove(); container = null; });
function mount(el: ReturnType<typeof createElement>) {
  container = document.createElement('div'); document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(el));
  return root;
}
const labelWith = (text: string) => [...container!.querySelectorAll('label')].find((l) => l.textContent?.includes(text))!;

describe('R4-FIX1a greyed labels', () => {
  it('click.time_lapse_only_label_turns_heat_on_and_keeps_it', () => {
    const c = new FlowController();
    const fake = { seed: 1, presence: null, presenceMax: 0, full: { ...day, window: 'clock', per: 'so far' }, at: () => ({ ...day, window: 'clock', per: 'so far' }) } as unknown as ClockFlow;
    c.update({ set, clockFlow: fake, store: {} as TrajectoryStore });
    expect(c.mode).toBe('peak');
    mount(createElement(FlowBar, { c, start_s: 25200 }));
    const label = labelWith('presence heat');
    expect(label.querySelector('input')!.disabled).toBe(true);
    // The label's default activation is cancelled: in a browser it would reach the input after React re-enabled it and
    // untick it again (U4-1). A programmatic click cannot show that order, so the cancel itself is checked.
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => { label.dispatchEvent(ev); });
    expect(ev.defaultPrevented).toBe(true);
    // One click: the time-lapse is on, the heat is ticked and drawn (the label's default click did not untick it).
    expect(c.mode).toBe('clock');
    expect(c.show.heat).toBe(true);
    expect(labelWith('presence heat').querySelector('input')!.checked).toBe(true);
    expect(c.overlay().show.heat).toBe(true);
  });

  it('click.2d_only_label_switches_to_2d_and_keeps_the_layer', () => {
    let dim = '3d';
    const c = new FlowController();
    c.update({ set, store: {} as TrajectoryStore });
    const root = mount(createElement(FlowBar, { c, start_s: 25200, dim3d: true, onNeed2d: () => { dim = '2d'; } }));
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => { labelWith('walker trails').dispatchEvent(ev); });
    expect(ev.defaultPrevented).toBe(true);
    expect(dim).toBe('2d');
    act(() => root.render(createElement(FlowBar, { c, start_s: 25200, dim3d: false, onNeed2d: () => {} })));
    expect(c.show.trails).toBe(true);
    expect(labelWith('walker trails').querySelector('input')!.checked).toBe(true);
  });

  it('click.wake_label_component', () => {
    let on = false, woke = 0;
    const render = (off: boolean) => createElement(WakeLabel, { off, why: ' (2D only)', checked: on, onChange: (x: boolean) => { on = x; }, onWake: () => { woke++; on = true; }, children: 'door counts' });
    const root = mount(render(true));
    expect(container!.textContent).toContain('(2D only)');
    act(() => { labelWith('door counts').click(); root.render(render(false)); });
    expect(woke).toBe(1);
    expect(on).toBe(true);
    expect(labelWith('door counts').querySelector('input')!.checked).toBe(true);
  });
});

describe('R4-FIX6 scorecard numbers', () => {
  it('format.one_rounding_rule', () => {
    const s = (mean: number, ci: number) => ({ n: 5, mean, ci, sd: 0, exact: false });
    expect(fmtStat(s(69.9161, 0.0803), '')).toBe('69.9 ± 0.1');
    expect(fmtStat(s(28.64, 0.71), '')).toBe('28.6 ± 0.7');
    expect(fmtStat(s(0.13714, 0.0071), '')).toBe('0.137 ± 0.007');
    expect(fmtStat(s(263.24, 3.14), 'people')).toBe('263.2 ± 3.1 people');
    expect(fmtStat(s(0.2846, 0.031), '%', 0, 100)).toBe('28 ± 3 %');
    expect(fmtStat({ n: 1, mean: 16.25, ci: 0, sd: 0, exact: true }, 's')).toBe('16.3 s');
    expect(fmtStat({ n: 1, mean: 5, ci: NaN, sd: 0, exact: false }, 's')).toBe('5 s (1 day)'); // UX loop 1 (R6a)
  });

  it('scorecard.tally_counts_per_person_rows_only', () => {
    const defs = metricDefs([]), by = (k: string) => defs.find((d) => d.key === k)!;
    const d = (verdict: 'clear difference' | 'within noise') => ({ mean: 1, ci: 0.1, rel: 0.1, clear: verdict === 'clear difference', verdict });
    const rows = [
      { def: by('queue_delay_total_ps'), better: null, descriptive: true, d: d('clear difference') }, // total: descriptive
      { def: by('queue_delay_total_ps'), better: true, perPerson: 'arrived' as const, d: d('clear difference') },
      { def: by('queue_delay_total_ps'), better: null, perPerson: 'present' as const, d: d('clear difference') }, // secondary
      { def: by('queue_max'), better: false, d: d('clear difference') },
      { def: by('queue_wait_mean_s'), better: null, d: d('within noise') },
    ];
    expect(questionTally(rows, 2)).toEqual({ better: 1, worse: 1, same: 1 });
  });
});

describe('R4-FIX5 A|B flow accuracy', () => {
  it('door.rate_unscaled_in_per_100', () => {
    const p = fixture('arch540-b-open-benching'), geo = doorGeom(p);
    const g = [...geo.values()].find((x) => x.code === 'D-14' && !x.open)!;
    expect(g).toBeDefined();
    const v: FlowView = { ...peak, doors: new Map([[g.id, { ab: st(60), ba: st(40) }]]) };
    const k = 100 / 263, scaled = scaleView(v, k);
    const raw = (ab: number, ba: number) => [g.namedIsB ? st(ab) : st(ba), g.namedIsB ? st(ba) : st(ab)] as const;
    const [i0, o0] = raw(60, 40), sd = scaled.doors.get(g.id)!, [i1, o1] = g.namedIsB ? [sd.ab, sd.ba] : [sd.ba, sd.ab];
    // The rate sits in the popover since the plain callouts (owner 2026-11-03); the callout's count keeps the norm label.
    const total = doorLines(g, v, i0, o0), per = doorLines(g, scaled, i1, o1, { k, label: ' per 100 arrived' });
    const rate = (ls: string[]) => ls.find((l) => l.includes('people/min per metre of door')); // R5-FIX9 plain words
    expect(rate(per)).toBeDefined();
    expect(rate(per)).toBe(rate(total)); // a physical door capacity, never per 100
    expect(calloutLines(g, scaled, i1, o1, { k, label: ' per 100 arrived' }).some((l) => l.includes('an hour per 100 arrived'))).toBe(true);
    expect(doorLines(g, scaled, i1, o1, { k, label: ' per 100 arrived' }).join(' ')).toContain('crossings/h per 100 arrived');
  });
});

describe('R4-FIX9 one room name', () => {
  it('names.wing_codes_and_wc', () => {
    expect(roomLabel({ id: 'a', label: 'Private Office N4 (east wing north)' }).full).toBe('PO-EN-N4 · Private office');
    expect(roomLabel({ id: 'b', label: 'Private Office N4 (east wing south)' }).code).toBe('PO-ES-N4');
    expect(roomLabel({ id: 'c', label: 'Meeting Room (west wing N1)' }).code).toBe('MR-W-N1');
    expect(roomLabel({ id: 'd', label: "Proposed Men's Room" }).full).toBe("Men's WC");
    expect(roomLabel({ id: 'e', label: 'Coffee Bar' }).full).toBe('Coffee Bar');
    const po = fixture('arch540-a-private-offices');
    const coded = po.rooms.map((r) => roomLabel(r).code).filter(Boolean);
    expect(new Set(coded).size).toBe(coded.length); // no two rooms share a code (N4 of two wings no longer collide)
  });

  it('callouts.wrap_never_truncate', () => {
    expect(wrapName('Wellness / Lounge Room (reception) ↔ Reception', 30).join(' ')).toBe('Wellness / Lounge Room (reception) ↔ Reception');
    expect(wrapName('Coffee Bar')).toEqual(['Coffee Bar']);
    const p = fixture('arch540-b-open-benching'), geo = doorGeom(p);
    for (const g of geo.values()) expect(calloutLines(g, peak, st(1), st(1)).join(' ')).not.toContain('…');
    // The door between two rooms is named by both (the D-52 case).
    const g = geo.get('L02-d-wellness-rec')!;
    expect(g.between).toContain('↔');
    expect(displayName(p.rooms.find((r) => r.id === 'L02-wc-women'))).toBe("Women's WC");
  });
});

describe('R4-FIX7 delta labels', () => {
  it('delta.labels_skip_zero_and_small_rooms', () => {
    const sq = (s: number): [number, number][] => [[0, 0], [s, 0], [s, s], [0, s]];
    const areas = [
      { key: 'r:big', name: 'Big', value: 0.004, cells: 1, poly: sq(5) }, // rounds to 0.00: never printed
      { key: 'r:small1', name: 'S1', value: -3, cells: 1, poly: sq(2) }, // small but a top-5 difference
      { key: 'r:big2', name: 'B2', value: 0.2, cells: 1, poly: sq(5) },
      ...Array.from({ length: 6 }, (_, i) => ({ key: `r:s${i}`, name: `s${i}`, value: 1 + i, cells: 1, poly: sq(2) })),
    ];
    const shown = labelledAreas(areas, 2);
    expect(shown.has('r:big')).toBe(false);
    expect(shown.has('r:small1')).toBe(true);
    expect(shown.has('r:big2')).toBe(true); // ≥ 12 m²
    expect(shown.has('r:s0')).toBe(false); // 4 m², not in the top 5
    expect(largestText({ value: -3.7, name: 'the desk zone in Open Plan' }, 2.8, 's walk to core', 1)).toBe('Colour clipped at ±2.8 s walk to core; largest: −3.7 s walk to core in the desk zone in Open Plan (ringed on the B − A map).');
    expect(largestText({ value: 1.2, name: 'Coffee Bar' }, 2.8, 's', 1)).toMatch(/^Largest difference: \+1\.2 s in Coffee Bar/);
  });
});

describe('R4-FIX10 / R4-FIX4 flow lines', () => {
  const plan = {
    id: 'two', levels: [{ id: 'L00' }],
    rooms: [
      { id: 'a', level: 'L00', tag: 'corridor', is_circulation: true, polygon: [[0, 0], [4, 0], [4, 10], [0, 10]] },
      { id: 'b', level: 'L00', tag: 'corridor', is_circulation: true, polygon: [[4, 0], [10, 0], [10, 10], [4, 10]] },
    ],
    doors: [{ id: 'd', level: 'L00', rooms: ['a', 'b'], segment: [[4, 4.5], [4, 5.5]] }],
  } as unknown as Plan;
  const cols = 5, rows = 5, n = cols * rows * SECTORS;
  const L: FlowLevelView = { id: 'L00', x0: 0, y0: 0, cols, rows, cell: 2, counts: new Float64Array(n), dir: new Float32Array(n * 2), pos: new Float32Array(n * 2), tot: new Float32Array(n) };
  const put = (col: number, row: number, y: number) => { const j = (row * cols + col) * SECTORS; (L.counts as Float64Array)[j] = 10; L.dir[j * 2] = 10; L.tot[j] = 10; L.pos[j * 2] = (col * 2 + 1) * 10; L.pos[j * 2 + 1] = y * 10; };
  for (let c = 0; c < cols; c++) { put(c, 0, 1); put(c, 2, 5); }

  it('routes.smoothed_never_cross_walls', () => {
    const W = wallIndex(plan, 'L00');
    for (const r of flowRoutes(plan, L, 10, 1)) {
      const s = smoothRoute(r, W);
      expect(s.pts.length).toBeGreaterThanOrEqual(4);
      for (let i = 0; i + 3 < s.pts.length; i += 2) expect(crossesWall(W, s.pts[i], s.pts[i + 1], s.pts[i + 2], s.pts[i + 3])).toBe(false);
    }
    expect(drawnAlpha(1)).toBe(LINE_ALPHA_MAX);
    expect(dashPxPerS(1)).toBe(30); // at any zoom at least 30 px/s
    expect(dashPxPerS(100)).toBeCloseTo(134, 9);
  });

  it('flow.one_busiest_named_once', () => {
    const v: FlowView = { ...peak, levels: [L], doors: new Map([['d', { ab: st(50), ba: st(5) }]]) };
    // Round 5 (R5-FIX5): one ranked list on one measure — a door by its crossings in + out, a corridor segment by the
    // people walking it — so with both layers on the door (50 + 5) leads; a link never borrows a door code.
    const both = busiest(plan, v, { lines: true, doors: true })!;
    expect(both.kind).toBe('door');
    expect(both.n).toBe(55);
    expect(both.door).toBe('d');
    const lines = busiest(plan, v, { lines: true, doors: false })!;
    expect(lines.kind).toBe('link');
    expect(lines.n).toBe(10);
    expect(lines.door).toBeUndefined();
    expect(lines.pts.length).toBeGreaterThan(1); // the route polyline for the ring and the spotlight
    const doors = busiest(plan, v, { lines: false, doors: true })!;
    expect(doors.kind).toBe('door');
    expect(doors.n).toBe(55);
    const c = new FlowController();
    c.update({ set: { ...set, views: { peak: v, day } }, plan });
    expect(c.stampLines()[0]).toMatch(/^busiest = 55 people\/h: /);
    expect(c.busiest()!.n).toBe(55);
    // The clock stamp carries its unit (R4-FIX8c) and trails cover ≥ 4 s of wall time at 300× (R4-FIX10c).
    c.clock.set({ speed: 300 });
    expect(c.trailS()).toBe(1200);
  });
});

describe('R4-FIX2 / R4-FIX8 labels', () => {
  it('pins.numbered_within_question', () => {
    expect(pinLabel({ q: 1, qn: 2, rank: 9 }, true)).toBe('Q1-2');
    expect(pinLabel({ q: 1, qn: 2, rank: 9 }, false)).toBe('#9');
    expect(andList(['the east wing north', 'the west wing'])).toBe('the east wing north and the west wing');
    expect(andList(['a', 'b', 'c'])).toBe('a, b and c');
  });
  it('png.standard_scale', () => {
    expect(standardScale(96 / 0.0254 / 200)).toBe('1:200');
    expect(standardScale(96 / 0.0254 / 480)).toBe('1:500');
  });
});
