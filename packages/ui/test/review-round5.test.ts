// @vitest-environment jsdom
// P6 visual review round 5 (coding agent, not a gate file): one worst element and one finding order (R5-FIX1), the
// "Found … → Change …" Answer on every tab (R5-FIX2), every drawn data mark a hit (R5-FIX3), one busiest in every Flow
// mode with a ring (R5-FIX5), per-desk rates never scaled and every scaled count labelled (R5-FIX6), room labels and key
// numbers (R5-FIX7), the scorecard tally from its cells (R5-FIX8), one mean ± CI formatter and plain words (R5-FIX9),
// no overprinted delta labels (R5-FIX10). The design models are hand-built over the two ARCH540 plans (no
// simulation: five 12-h runs per plan would not fit a unit test); slot A here = open-plan benching (the owner's B), slot
// B = private offices (the owner's A), the reverse of the app's default order (scenes.ts).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { centroid, deskZones, designStatic, elementOf, loadPlan, resolveConfig, SECTORS, type DesignRun, type DesignStatic, type Plan, type RunRecord } from '@behavior-sim/sim-core';
import { buildModel, designElements, worstElement, type DesignModel } from '../src/app/design/model';
import { answerOf, answerText, findings, pinLabel, type Finding } from '../src/app/design/findings';
import { formatMeanCI, meanCiParts } from '../src/charts/format';
import { FindingsPanel } from '../src/app/DesignPanels';
import { drawCirculation, drawCore, drawEncounters, drawPins, q2Radius, type Hit } from '../src/layers/design';
import { dispatchClick, hitAt } from '../src/view/interact';
import { drawMovement, movementHits, movementRingRooms, type MovementOverlay } from '../src/layers/movement';
import { busiest, busyText, flowRanking } from '../src/app/flow/links';
import { FlowController } from '../src/app/flow/controller';
import { flowStripText, FlowLegend } from '../src/app/flow/FlowControls';
import type { ClockFlow, FlowLevelView, FlowSet, FlowView, RibbonView } from '../src/app/flow/model';
import { flowAnswer } from '../src/app/ViewPanels';
import { drawPlanLabels, labelCandidates } from '../src/layers/plan';
import { displayName, roomLabel, roomName } from '../src/app/names';
import { largestTagBox, placeValueLabels, questionTally, rowVerdict, Scorecard } from '../src/ab/AbView';
import type { AbResult } from '../src/ab/compare';
import { fitView, levelBox, toScreen, type View } from '../src/view/transform';
import { warningsLine } from '../src/app/warnings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const HERE = import.meta.url;
const fixture = (name: string) => loadPlan(JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${name}.json`, HERE), 'utf8'))) as Plan;
const CFG = resolveConfig({ preset: 'office', run: { seed: 1, walk_cell_m: 0.25, duration_s: 12 * 3600 }, occupancy: { k_meas: { default: 1, peak: 1 } } });
const RAW_ID = /\b(el|st|L0\d)-/;

/** A 2D context that draws nothing and measures 6 px per character. */
function stubCtx(W = 1400, H = 900): CanvasRenderingContext2D {
  const t = { a: 1, d: 1 };
  const o: Record<string | symbol, unknown> = { canvas: { width: W, height: H }, getTransform: () => t, measureText: (s: string) => ({ width: String(s).length * 6 }) };
  return new Proxy(o, { get: (x, k) => (k in x ? x[k] : () => {}), set: (x, k, v) => { x[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
}

// --- Hand-built design models -------------------------------------------------------------------------------------
interface Spec { delays: [string, number, number][]; peaks: Record<string, number>; cells: { room: string; planned: number; chance: number; copresence: number; dx?: number }[]; liftWait: number; cop: number }
function model(plan: Plan, st: DesignStatic, spec: Spec): DesignModel {
  const seeds = [1, 2, 3, 4, 5];
  const at = (id: string) => centroid(plan.rooms.find((r) => r.id === id)!.polygon);
  const runs: DesignRun[] = seeds.map((seed, i) => {
    const f = 1 + 0.03 * (i - 2);
    const cells = spec.cells.map((c) => { const p = at(c.room); return { level: 'L02', cell: 0, x: p[0] + (c.dx ?? 0), y: p[1], room: c.room, category: plan.rooms.find((r) => r.id === c.room)!.is_circulation ? 'circulation' : 'amenity', planned: c.planned * f, chance: c.chance * f, copresence: c.copresence * f }; });
    const sum = (k: 'planned' | 'chance' | 'copresence') => cells.reduce((s, c) => s + c[k], 0);
    const cat = (k: string) => ({ planned: cells.filter((c) => c.category === k).reduce((s, c) => s + c.planned, 0), chance: cells.filter((c) => c.category === k).reduce((s, c) => s + c.chance, 0), copresence: cells.filter((c) => c.category === k).reduce((s, c) => s + c.copresence, 0) });
    return {
      seed, arrived_distinct: 250 + i,
      delays: spec.delays.map(([id, ps, mq]) => ({ id, ...elementOf(plan, id)!, waits: 10, delay_ps: ps * f, mean_s: 3, p95_s: 6, max_queue: mq, max_queue_t: 3600 + 60 * i })),
      vertical: { lift_trips: 100, stair_trips: 20, stair_share: 0.17, lift_wait: { mean: spec.liftWait * f, p50: spec.liftWait, p90: spec.liftWait * 1.5, p95: spec.liftWait * 1.8, max: spec.liftWait * 2 } } as never,
      encounters: { cells: cells as never, totals: { planned: sum('planned'), chance: sum('chance'), copresence: sum('copresence') }, by_category: { circulation: cat('circulation'), workspace: cat('workspace'), amenity: cat('amenity'), meeting: cat('meeting'), other: cat('other') } as never, person_hours: 2000 },
      crowding: plan.rooms.map((r) => ({ room: r.id, tag: r.tag, level: r.level, peak: (spec.peaks[r.id] ?? 0) * f, capacity: r.capacity, ratio: r.capacity ? ((spec.peaks[r.id] ?? 0) * f) / r.capacity : 0, time_of_use_s: 0 })),
      metrics: { copresence_share: spec.cop * f, utilisation_average: 0.5 * f, utilisation_peak_hour: 0.6, queue_wait_mean_s: 5 * f, queue_wait_p95_s: 12 * f, chance_encounters_per_person_hour: 0.1 * f, copresence_per_100m2: 2 * f },
    };
  });
  const records = runs.map((r) => ({ seed: r.seed, summary: { per_space: Object.fromEntries(plan.rooms.map((x) => [x.id, { mean_occupancy: 0.5, peak_occupancy: 1 }])), metrics: r.metrics }, population: { arrived: 270 } })) as unknown as RunRecord[];
  return buildModel(plan, CFG, st, runs, records);
}

let A: DesignModel, B: DesignModel, planA: Plan, planB: Plan;
const CARS = ['el-a1', 'el-a2', 'el-a3', 'el-b1', 'el-b2', 'el-b3'];
beforeAll(() => {
  planA = fixture('arch540-b-open-benching'); planB = fixture('arch540-a-private-offices');
  const office = (p: Plan) => p.rooms.find((r) => r.tag === 'cellular')!.id;
  const conf = (p: Plan) => p.rooms.find((r) => r.tag === 'meeting' && r.capacity >= 4)!;
  const cafe = (p: Plan) => p.rooms.find((r) => r.tag === 'cafe-kitchen')!.id, wc = (p: Plan) => p.rooms.find((r) => r.tag === 'wc')!.id, corr = (p: Plan) => p.rooms.find((r) => r.is_circulation && r.tag === 'corridor')!.id;
  const spec = (p: Plan, k: number): Spec => ({
    // Six lift cars at 300 person-seconds each (a bank of 1800) and one door at 700: the door is the largest single
    // element, the bank the worst element (R5-FIX1).
    delays: [...CARS.map((c): [string, number, number] => [`${c}:L02`, 300 * k, 3]), ['L02-d-wc-women-n', 700 * k, 4]],
    peaks: { [office(p)]: 3, [conf(p).id]: conf(p).capacity + 3 },
    cells: [{ room: cafe(p), planned: 4, chance: 17, copresence: 2 }, { room: wc(p), planned: 9, chance: 30, copresence: 1 }, { room: corr(p), planned: 2, chance: 6, copresence: 0.5 }],
    liftWait: 40, cop: 0.2 * k,
  });
  A = model(planA, designStatic(planA, CFG), spec(planA, 1));
  B = model(planB, designStatic(planB, CFG), spec(planB, 0.8));
}, 180_000);

let container: HTMLDivElement | null = null;
afterEach(() => { container?.remove(); container = null; });
function mount(el: ReturnType<typeof createElement>) {
  container = document.createElement('div'); document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(el));
  return root;
}

// --- R5-FIX1 -------------------------------------------------------------------------------------------------------
describe('R5-FIX1 one worst element, one finding order', () => {
  it('worst.element_answer_pin_table_scorecard_agree', () => {
    const w = worstElement(A)!;
    expect(w.id.startsWith('bank:')).toBe(true); // the lift bank counted as ONE element (1800 > the 700 door)
    expect(w.name).toBe('lift bank A–B');
    expect(designElements(A).filter((e) => e.kind === 'door')[0].delay.mean).toBeLessThan(w.delay.mean);
    const fs = findings(A), q2 = fs.filter((f) => f.q === 2 && !f.artefact);
    expect(q2[0].qn).toBe(1);
    expect(q2[0].element).toBe(w.id);
    const ans = answerOf(A, 2, fs)!;
    expect(ans.element).toBe(w.id);
    // One number: the card, the Answer and the Q2 table row quote the same mean ± CI.
    const num = formatMeanCI(w.delay, 'person-seconds');
    expect(q2[0].number).toBe(num);
    expect(ans.found).toContain(num);
    expect(A.values.queue_delay_worst_ps).toEqual(w.perSeed);
    expect(A.metrics.queue_delay_worst_run_ps).toBeDefined(); // the per-run maxima stay, for the drawer only
    // The scorecard row names the same element and prints the same table value.
    const r: AbResult = { scenario: CFG.scenario, seeds: [1, 2, 3, 4, 5], build_hash: 'test', plans: { a: { id: planA.id, hash: 'a' }, b: { id: planB.id, hash: 'b' } }, metrics: {} };
    mount(createElement(Scorecard, { r, a: A, b: B }));
    const row = [...container!.querySelectorAll('tr')].find((tr) => tr.textContent?.startsWith('Time lost at the worst element') && tr.textContent.includes('— total'))!;
    expect(row.textContent).toContain(`A: ${w.name}`);
    expect(row.querySelectorAll('td')[1].textContent).toBe(formatMeanCI(A.metrics.queue_delay_worst_ps, 'person-seconds lost a day'));
  });

  it('q2.one_area_scale_and_callout_rounding', () => {
    const w = worstElement(A)!, v = fitView(levelBox(planA, 'L02'), 1100, 800, 1);
    const hits = drawCirculation(stubCtx(1400, 900), v, A, 'L02', 'per day', () => '09:00');
    const circles = hits.filter((h) => h.kind === 'element' && !h.box);
    // The largest glyph is the largest number: radii in the order of time lost, on one scale.
    const bank = circles.find((h) => h.key === w.id)!;
    expect(bank.r).toBe(Math.max(8, q2Radius(w.delay.mean, w.delay.mean)));
    expect(Math.max(...circles.map((h) => h.r))).toBe(bank.r);
    // The gutter callout of the bank prints the card's number (1690, never 1688).
    const box = hits.find((h) => h.box && h.key === w.id)!;
    expect(box.lines![1].startsWith(formatMeanCI(w.delay, 'person-seconds'))).toBe(true);
    expect(box.halo).toEqual([bank.x, bank.y]);
  });

  it('findings.model_notes_after_real_and_pins_qn1', () => {
    const fs = findings(A);
    const first = fs.findIndex((f) => f.artefact);
    expect(first).toBeGreaterThan(0);
    expect(fs.slice(first).every((f) => f.artefact)).toBe(true); // artefact cards never precede real findings
    for (const q of [1, 2, 3, 4] as const) {
      const real = fs.filter((f) => f.q === q && !f.artefact);
      if (real.length) expect(pinLabel(real[0], true)).toBe(`Q${q}-1`);
    }
    // Owner decision 2026-10-20 (item 5): one-desk offices with a visitor are ONE grouped, low-ranked note.
    expect(fs.filter((f) => f.id === 'crowd-one-place' && f.artefact === 'not crowding').length).toBe(1);
    // The panel: real cards first, model notes folded, their levers hidden.
    mount(createElement(FindingsPanel, { model: A, findings: fs, selected: null, onSelect: () => {}, q: 3 }));
    const notes = container!.querySelector('details.modelnotes')!;
    expect(notes.querySelector('summary')!.textContent).toContain('Model notes (not design findings)');
    expect(notes.querySelectorAll('.lever').length).toBe(0);
    const hint = container!.querySelector('.findings .hint')!;
    expect(hint.textContent).toBe('Click a finding to zoom the plan to it');
    expect(hint.compareDocumentPosition(container!.querySelector('.findings ol')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // above the list
  });
});

// --- R5-FIX2 -------------------------------------------------------------------------------------------------------
describe('R5-FIX2 Found → Change on every tab', () => {
  it('answer.every_question_tag_and_kind', () => {
    const fs = findings(A);
    const cases: [1 | 2 | 3 | 4, string, 'pc' | 'co'][] = [[1, '', 'pc'], [2, '', 'pc'], ...[...A.static.amenity.map((a) => a.tag), 'cellular'].map((t): [3, string, 'pc'] => [3, t, 'pc']), [4, '', 'pc'], [4, '', 'co']];
    for (const [q, tag, kinds] of cases) {
      const a = answerOf(A, q, fs, tag, kinds);
      expect(a, `Q${q} ${tag} ${kinds}`).not.toBeNull();
      const t = answerText(a);
      expect(t.length).toBeGreaterThan(20);
      expect(t).toContain('→');
      expect(t, t).not.toMatch(RAW_ID);
    }
    // Q3 follows the selected tag: the café sentence names the café, the WC sentence the WC.
    expect(answerOf(A, 3, fs, 'cafe-kitchen')!.found).toMatch(/café/);
    expect(answerOf(A, 3, fs, 'wc')!.found).toMatch(/WC/);
    // Q4 describes the layer drawn.
    expect(answerOf(A, 4, fs, '', 'pc')!.found).toMatch(/encounters/);
    expect(answerOf(A, 4, fs, '', 'co')!.found).toMatch(/sit near/);
    // A relative-rule lever carries the plain caveat.
    const q2 = answerOf(A, 2, fs)!;
    expect(q2.change).toMatch(/^Change: .*no code limit checked\)$/);
  });
});

// --- R5-FIX3 -------------------------------------------------------------------------------------------------------
describe('R5-FIX3 every drawn data mark answers a click', () => {
  const ROOM = { title: 'ROOM', lines: ['room popover'] };
  it('click.desk_dot_q4_cell_q2_callout_not_room', () => {
    const v = fitView(levelBox(planA, 'L02'), 1100, 800, 1), ctx = stubCtx();
    const core = drawCore(ctx, v, A, 'L02');
    const dot = core.find((h) => h.kind === 'mark')!;
    const a1 = dispatchClick(hitAt(core, dot.x + 1, dot.y), ROOM, dot.x + 1, dot.y);
    expect(a1.type).toBe('popover');
    expect((a1 as { title: string }).title).toMatch(/^Desk/);
    expect((a1 as { lines: string[] }).lines.join(' ')).toMatch(/ s \/ .* m to /);
    const cells: Hit[] = [];
    drawEncounters(ctx, v, A, 'L02', 'pc', undefined, false, cells);
    const c = cells[0];
    const a2 = dispatchClick(hitAt(cells, c.x, c.y), ROOM, c.x, c.y) as { type: string; title: string };
    expect(a2.title).toMatch(/^This 1 m spot: .* encounters a day \(planned .*, chance .*\)$/);
    const q2 = drawCirculation(ctx, v, A, 'L02', 'per day', () => '09:00'), box = q2.find((h) => h.box)!;
    const cx = (box.box![0] + box.box![2]) / 2, cy = (box.box![1] + box.box![3]) / 2;
    const a3 = dispatchClick(hitAt(q2, cx, cy), ROOM, cx, cy) as { type: string; halo?: [number, number] };
    expect(a3.type).toBe('popover');
    expect(a3.halo).toEqual(box.halo); // the circle of the element is ringed
  });

  it('click.flow_segment_not_room', () => {
    const { plan, L } = twoRooms();
    const v: View = { scale: 40, ox: -1, oy: 11 };
    const view: FlowView = { window: 'peak', t0: 0, t1: 3600, per: 'hour', n: 5, seeds: [1, 2, 3, 4, 5], levels: [L], doors: new Map(), ribbons: [], flowMax: 10, ribbonMax: 0 };
    const ov: MovementOverlay = { on: true, show: { lines: true, doors: false, ribbons: false, trails: false, heat: false }, view, scale: { flowMax: 10, ribbonMax: 0 }, t: NaN, phase: 0, store: null, doorLabels: 6, dashes: false };
    drawMovement(stubCtx(600, 500), v, plan, 0, ov);
    const seg = movementHits.find((h) => h.seg)!;
    const mx = (seg.seg![0] + seg.seg![2]) / 2, my = (seg.seg![1] + seg.seg![3]) / 2;
    const a = dispatchClick(hitAt(movementHits, mx, my + 2), ROOM, mx, my + 2) as { type: string; title: string };
    expect(a.type).toBe('popover');
    expect(a.title).toMatch(/^This corridor: 10 people\/h at the peak hour/);
  });

  it('click.chip_only_toggles', () => {
    const v: View = { scale: 20, ox: 0, oy: 40 };
    const f = (id: string, q: 1 | 2, x: number): Finding => ({ id, q, severity: 2, text: id, number: '1', certainty: 'note', lever: '', thresholds: [], evidence: 'ev', rank: 1, qn: 1, pin: { level: 'L02', point: [x, 20] } });
    const fs = [f('a', 1, 10), f('b', 1, 10.2), f('c', 2, 10.1)];
    const hits = drawPins(stubCtx(800, 800), v, fs, 'L02', null, 1);
    const chip = hits.find((h) => h.kind === 'cluster')!;
    expect(chip.ids).toEqual(['a', 'b']); // the other question's pin stays out of the chip
    expect(chip.text).toContain('+1 more pin here (click to fan out)');
    // The cursor over the chip does not fan it out (the chip stays under it); a click only toggles.
    const again = drawPins(stubCtx(800, 800), v, fs, 'L02', null, 1, [chip.x, chip.y]);
    const h = hitAt(again, chip.x, chip.y)!;
    expect(h.kind).toBe('cluster');
    expect(dispatchClick(h, { title: 'ROOM', lines: [] }, chip.x, chip.y)).toEqual({ type: 'toggleCluster', key: chip.key });
  });
});

// --- R5-FIX5 / R5-FIX6 -----------------------------------------------------------------------------------------------
const st = (mean: number) => ({ n: 5, mean, sd: 1, ci: 2, exact: false });
function twoRooms() {
  const plan = {
    id: 'two', levels: [{ id: 'L00' }],
    rooms: [
      { id: 'a', level: 'L00', tag: 'corridor', is_circulation: true, polygon: [[0, 0], [4, 0], [4, 10], [0, 10]] },
      { id: 'b', level: 'L00', tag: 'cafe-kitchen', label: 'Coffee Bar', is_circulation: false, polygon: [[4, 0], [10, 0], [10, 10], [4, 10]] },
    ],
    doors: [{ id: 'd', level: 'L00', rooms: ['a', 'b'], segment: [[4, 4.5], [4, 5.5]] }],
    vertical_links: [], targets: [], service_points: [],
  } as unknown as Plan;
  const cols = 5, rows = 5, n = cols * rows * SECTORS;
  const L: FlowLevelView = { id: 'L00', x0: 0, y0: 0, cols, rows, cell: 2, counts: new Float64Array(n), dir: new Float32Array(n * 2), pos: new Float32Array(n * 2), tot: new Float32Array(n) };
  const put = (col: number, row: number, y: number, c = 10) => { const j = (row * cols + col) * SECTORS; (L.counts as Float64Array)[j] = c; L.dir[j * 2] = c; L.tot[j] = c; L.pos[j * 2] = (col * 2 + 1) * c; L.pos[j * 2 + 1] = y * c; };
  for (let c = 0; c < cols; c++) { put(c, 0, 1); put(c, 2, 5); }
  return { plan, L };
}
const fv = (window: FlowView['window'], per: FlowView['per'], L: FlowLevelView, k: number, door: [number, number], ribbons: RibbonView[] = []): FlowView =>
  ({ window, t0: window === 'peak' ? 3600 : 0, t1: window === 'peak' ? 7200 : 12 * 3600, per, n: 5, seeds: [1, 2, 3, 4, 5], levels: [{ ...L, counts: Float64Array.from(L.counts as ArrayLike<number>, (x) => x * k) }], doors: new Map([['d', { ab: st(door[0]), ba: st(door[1]) }]]), ribbons, flowMax: 10 * k, ribbonMax: 0 });

describe('R5-FIX5 one busiest in every mode, always ringed', () => {
  it('flow.headline_in_ring_callout_every_mode', () => {
    const { plan, L } = twoRooms();
    const peak = fv('peak', 'hour', L, 1, [30, 11]), day = fv('day', 'day', L, 12, [96, 48]), clock = fv('clock', 'so far', L, 7, [60, 9]);
    const set: FlowSet = { n: 5, seeds: [1, 2, 3, 4, 5], cell_m: 2, bin_s: 300, peak: { t0: 3600, t1: 7200 }, views: { peak, day } };
    const c = new FlowController();
    c.update({ set, plan, clockFlow: { seed: 1, presence: null, presenceMax: 0, full: clock, at: () => clock } as unknown as ClockFlow });
    for (const mode of ['peak', 'day', 'clock'] as const) {
      c.update({ mode });
      const b = c.busiest()!, head = busyText(b.n), ov = c.overlay();
      expect(ov.busiest, mode).toBeDefined();
      expect(ov.busiest!.tag).toContain(head);
      drawMovement(stubCtx(900, 600), { scale: 40, ox: -1, oy: 11 }, plan, 0, ov);
      // The headline number appears verbatim in the ringed door's callout or the corridor tag.
      expect(movementHits.some((h) => h.box && h.text.includes(ov.busiest!.tag)), mode).toBe(true);
      expect(c.stampLines()[0]).toContain(head);
      expect(flowAnswer(c, plan, CFG)!.found, mode).toContain(head);
      // A named door's count equals its in + out.
      const d = flowRanking(plan, c.view(), c.show).find((x) => x.kind === 'door')!;
      const f = c.view()!.doors.get('d')!;
      expect(d.n).toBeCloseTo(f.ab.mean + f.ba.mean, 9);
      expect(d.n).toBeCloseTo((d.inn ?? 0) + (d.out ?? 0), 9);
    }
    // Ribbons only: the door sentences give way to the top destination.
    c.update({ mode: 'peak' }); c.setShow({ lines: false, doors: false, ribbons: true });
    expect(flowAnswer(c, plan, CFG)!.ribbonsOnly).toBe(true);
  });

  it('flow.ring_on_fit_b_corridor', () => {
    const plan = fixture('arch540-a-private-offices'), lv = 'L02';
    const b = levelBox(plan, lv), cell = 2, cols = Math.ceil((b.x1 - b.x0) / cell) + 1, rows = Math.ceil((b.y1 - b.y0) / cell) + 1, n = cols * rows * SECTORS;
    const L: FlowLevelView = { id: lv, x0: b.x0, y0: b.y0, cols, rows, cell, counts: new Float64Array(n), dir: new Float32Array(n * 2), pos: new Float32Array(n * 2), tot: new Float32Array(n) };
    const corr = plan.rooms.filter((r) => r.level === lv && r.is_circulation).sort((p, q) => area(q.polygon) - area(p.polygon))[0];
    const p = centroid(corr.polygon), ci = Math.floor((p[0] - b.x0) / cell), cj = Math.floor((p[1] - b.y0) / cell);
    for (let k = -2; k <= 2; k++) { const j = (cj * cols + ci + k) * SECTORS; (L.counts as Float64Array)[j] = 40; L.dir[j * 2] = 40; L.tot[j] = 40; L.pos[j * 2] = (b.x0 + (ci + k + 0.5) * cell) * 40; L.pos[j * 2 + 1] = p[1] * 40; }
    const view: FlowView = { window: 'peak', t0: 0, t1: 3600, per: 'hour', n: 5, seeds: [1, 2, 3, 4, 5], levels: [L], doors: new Map(), ribbons: [], flowMax: 40, ribbonMax: 0 };
    const c = new FlowController();
    c.update({ set: { n: 5, seeds: [1, 2, 3, 4, 5], cell_m: 2, bin_s: 300, peak: { t0: 0, t1: 3600 }, views: { peak: view, day: { ...view, window: 'day', per: 'day' } } }, plan });
    const it0 = busiest(plan, c.view(), c.show)!;
    expect(it0.kind).toBe('link');
    expect(it0.doorCode).toBeUndefined(); // a corridor never borrows a door code
    expect(it0.name).not.toMatch(/\bD-\d/);
    const ov = c.overlay();
    expect(ov.busiest?.tag).toBe('corridor · 40/h');
    drawMovement(stubCtx(1200, 900), fitView(levelBox(plan, lv), 900, 800, 1), plan, 0, ov);
    expect(movementHits.some((h) => h.box && h.text.includes('corridor · 40/h'))).toBe(true);
    void movementRingRooms;
  });
});

describe('R5-FIX6 per-desk rates never scaled; scaled counts labelled', () => {
  const plan = fixture('arch540-b-open-benching'), z = deskZones(plan).zones.filter((x) => x.desks >= 4)[0];
  const cafe = plan.rooms.find((r) => r.tag === 'cafe-kitchen')!;
  const rib: RibbonView = { key: 'k', zone: z.id, level: 'L02', from: z.point, dest: cafe.id, destLevel: 'L02', purpose: 1, via: cafe.id, to: centroid(cafe.polygon), crossLevel: false, trips: 120, stat: st(120), v: [118, 119, 120, 121, 122] };
  const { L } = twoRooms();
  const mk = (norm: number) => {
    const day: FlowView = { window: 'day', t0: 0, t1: 12 * 3600, per: 'day', n: 5, seeds: [1, 2, 3, 4, 5], levels: [{ ...L, id: 'L02' }], doors: new Map([['L02-d-wc-women-n', { ab: st(96), ba: st(40) }]]), ribbons: [rib], flowMax: 240, ribbonMax: 120 };
    const peak: FlowView = { ...day, window: 'peak', t0: 3600, t1: 7200, per: 'hour', flowMax: 30 };
    const c = new FlowController();
    c.update({ set: { n: 5, seeds: [1, 2, 3, 4, 5], cell_m: 2, bin_s: 300, peak: { t0: 3600, t1: 7200 }, views: { peak, day } }, plan, norm, normLabel: norm !== 1 ? ' per 100 arrived' : '' });
    return c;
  };
  it('ab.top_zone_label_equals_single_plan', () => {
    const one = mk(1), per100 = mk(100 / 263);
    expect(one.zoneMarkLabel()).toMatch(/^top zone: \d+(\.\d)? trips per desk \(\d+ desks\)$/);
    expect(per100.zoneMarkLabel()).toBe(one.zoneMarkLabel());
    expect(per100.overlay().zoneMark).toBeUndefined(); // ribbons off: no mark
    per100.setShow({ ribbons: true });
    expect(per100.overlay().zoneMark?.label).toBe(one.zoneMarkLabel());
  });
  it('ab.scaled_counts_carry_the_suffix', () => {
    const a = mk(100 / 263), b = mk(100 / 240);
    a.setShow({ ribbons: true }); b.setShow({ ribbons: true });
    const texts: string[] = [];
    for (const mode of ['peak', 'day'] as const) {
      act(() => { a.update({ mode }); b.update({ mode }); });
      texts.push(...a.stampLines(), a.windowBadge(), ...flowStripText(a, 25200));
      mount(createElement(FlowLegend, { c: a, start_s: 25200, other: b, names: ['A', 'B'] }));
      texts.push(container!.textContent ?? '');
      container!.remove(); container = null;
    }
    // Every count with a count unit is followed (after an optional "(day mean)") by the per-100 suffix.
    const COUNT = /\d[\d.]*\s*(?:people\/h|crossings\/h|trips\/day|\/h|people so far|crossings so far)/g;
    for (const t of texts) for (const m of t.matchAll(COUNT)) {
      const after = t.slice(m.index! + m[0].length, m.index! + m[0].length + 40);
      expect(after, `${m[0]}${after}`).toMatch(/^( \(day mean\))? per 100 arrived/);
    }
    expect(texts.join(' ')).toContain('per 100 arrived');
  });
});

// --- R5-FIX7 -------------------------------------------------------------------------------------------------------
const area = (p: readonly (readonly [number, number])[]) => Math.abs(p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
describe('R5-FIX7 room labels and one name', () => {
  it('labels.every_named_room_has_label_or_key', () => {
    for (const name of ['arch540-b-open-benching', 'arch540-a-private-offices']) {
      const plan = fixture(name), v = fitView(levelBox(plan, 'L02'), 1060, 598, 1);
      // Every room a callout, ring, pin or Answer could name: all non-circulation rooms of the level.
      const must = new Set(plan.rooms.filter((r) => r.level === 'L02' && !r.is_circulation).map((r) => r.id));
      const dots = plan.targets.filter((t) => t.type === 'desk').map((t) => toScreen(v, t.point[0], t.point[1]));
      const res = drawPlanLabels(stubCtx(1330, 620), v, plan, 'L02', { halo: true, keyTiers: true, must, avoidPts: dots });
      for (const id of must) expect(res.labelled.has(id) || res.keyed.some((k) => k.id === id), `${name} ${id}`).toBe(true);
      expect(res.keyed.map((k) => k.n)).toEqual(res.keyed.map((_, i) => i + 1));
      // The key lists the room's one name.
      for (const k of res.keyed) expect(k.name).toBe(roomLabel(plan.rooms.find((r) => r.id === k.id)!).full);
    }
  });
  it('names.one_label_everywhere', () => {
    const plan = fixture('arch540-b-open-benching');
    for (const r of plan.rooms) expect(roomName(plan, r.id)).toBe(displayName(r));
    expect(labelCandidates({ id: 'x', label: 'Conference (north)', tag: 'meeting' }, true)).toContain('CONF');
    expect(labelCandidates({ id: 'x', label: 'Meeting Room (west wing NE)', tag: 'meeting' }, true)).toContain('MTG');
    expect(labelCandidates({ id: 'x', label: 'Reception', tag: 'reception' }, true)).toContain('RECEP');
    expect(labelCandidates({ id: 'x', label: 'Reception', tag: 'reception' })).toEqual(['Reception']); // render-gate page: unchanged
    // Finding texts use the plan label of the room.
    const fs = findings(A), crowd = fs.find((f) => f.id.startsWith('crowd-') && !f.artefact)!;
    expect(crowd.text.startsWith(roomName(planA, crowd.id.slice(6)))).toBe(true);
    for (const f of fs) expect(f.text, f.text).not.toMatch(RAW_ID);
  });
});

// --- R5-FIX8 -------------------------------------------------------------------------------------------------------
describe('R5-FIX8 scorecard tally from its cells', () => {
  it('scorecard.rendered_cells_equal_strip', () => {
    const r: AbResult = { scenario: CFG.scenario, seeds: [1, 2, 3, 4, 5], build_hash: 'test', plans: { a: { id: planA.id, hash: 'a' }, b: { id: planB.id, hash: 'b' } }, metrics: {} };
    mount(createElement(Scorecard, { r, a: A, b: B }));
    const blocks = [...container!.querySelectorAll('.table-wrap.score')].filter((d) => d.querySelector('p.tally'));
    expect(blocks.length).toBe(4);
    let verdicts = 0;
    for (const d of blocks) {
      const cnt = (v: string) => d.querySelectorAll(`td[data-verdict="${v}"]`).length;
      const m = /▲ B better on (\d+).*▼ worse on (\d+).*= same on (\d+)/.exec(d.querySelector('p.tally')!.textContent ?? '')!;
      expect([cnt('better'), cnt('worse'), cnt('same')]).toEqual([Number(m[1]), Number(m[2]), Number(m[3])]);
      verdicts += cnt('better') + cnt('worse');
      // Utilisation rows are descriptive: no pill, out of the tally.
      for (const tr of d.querySelectorAll('tr')) if (/Desk utilisation/.test(tr.textContent ?? '')) expect(tr.querySelector('td[data-verdict]')!.getAttribute('data-verdict')).toBe('descriptive');
      expect(d.querySelector('p.qsentence')!.textContent).toMatch(/^Q\d: /);
    }
    expect(verdicts).toBeGreaterThan(0);
    expect(container!.textContent).not.toContain('clear difference');
    expect(container!.querySelector('.bottomline')!.textContent).toMatch(/per person who arrived/);
    // Deltas at the decimal place of their values.
    expect(meanCiParts(-0.534, 0.21, 'sig', -Infinity, 1)).toEqual(['-0.5', '0.2']);
  });
  it('scorecard.one_predicate', () => {
    const def = { key: 'utilisation_average', q: 3, label: 'u', unit: '%', kind: 'run', window: '' } as never;
    expect(rowVerdict({ def, better: null, d: { mean: -0.01, ci: 0.001, rel: 0, clear: true, verdict: 'clear difference' } })).toBe('descriptive');
    expect(questionTally([{ def, better: null, d: { mean: -0.01, ci: 0.001, rel: 0, clear: true, verdict: 'clear difference' } }], 3)).toEqual({ better: 0, worse: 0, same: 0 });
  });
});

// --- R5-FIX9 -------------------------------------------------------------------------------------------------------
describe('R5-FIX9 one mean ± CI formatter, plain words', () => {
  it('format.never_plus_minus_zero', () => {
    const cases: [number, number, string, number][] = [[7.1, 0.03, '%', 1], [0.0712, 0.0032, '%', 100], [0.697, 0.0041, '%', 100], [69.7, 0.4, '', 1], [263.24, 0.04, 'people', 1], [1688, 0.3, '', 1], [1688, 120, '', 1], [0.137, 0.007, '', 1], [12, 1e-9, 's', 1], [5, 0, 's', 1], [3.4, 0.0001, 's', 1]];
    for (const [mean, ci, unit, scale] of cases) {
      const s = formatMeanCI({ n: 5, mean, ci, exact: false }, unit, scale);
      // "± 0" as a whole CI ("± 0 %", "± 0") or a CI of zeros ("± 0.0"); "± 0.3" is a real CI (the brief's own examples
      // "7.1 ± 0.3 %" would match a literal /± 0(\D|$)/, so the test reads it as "a zero CI").
      expect(s, s).not.toMatch(/± 0(?![.\d])/);
      expect(s, s).not.toMatch(/± 0\.0*(?![\d])/);
    }
    expect(formatMeanCI({ n: 5, mean: 0.0712, ci: 0.0032, exact: false }, '%', 100)).toBe('7.1 ± 0.3 %');
    expect(formatMeanCI({ n: 5, mean: 0.697, ci: 0.0041, exact: false }, '%', 100)).toBe('69.7 ± 0.4 %');
    expect(formatMeanCI({ n: 5, mean: 1688, ci: 120, exact: false }, '')).toBe('1690 ± 120');
  });
  it('words.no_shorthand_in_rendered_strings', () => {
    const root = new URL('../src/', HERE), bad: string[] = [];
    const walk = (dir: URL) => {
      for (const f of readdirSync(dir)) {
        const u = new URL(f, dir);
        if (statSync(u).isDirectory()) { walk(new URL(`${f}/`, dir)); continue; }
        // thresholds.ts keeps its sources (rendered through plainSource only).
        if (!/\.(ts|tsx)$/.test(f) || f === 'thresholds.ts') continue;
        const code = readFileSync(u, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
        for (const t of ['p·s', 'p/min/m', 'spec §']) if (code.includes(t)) bad.push(`${f}: ${t}`);
      }
    };
    walk(root);
    expect(bad).toEqual([]);
    expect(warningsLine(['W_GRIDLOCK actor 1', 'W_GRIDLOCK actor 2', 'W_NO_ROUTE actor 3'])).toBe('Model notes: 2 brief jams, 1 person had no route');
  });
});

// --- R5-FIX10 ------------------------------------------------------------------------------------------------------
describe('R5-FIX10 no overprinted or clipped labels', () => {
  it('delta.labels_never_intersect_and_stay_in_pane', () => {
    for (const name of ['arch540-b-open-benching', 'arch540-a-private-offices']) {
      const plan = fixture(name), W = 420, H = 380, v = fitView(levelBox(plan, 'L02'), W, H, 1);
      const named = drawPlanLabels(stubCtx(W, H + 30), v, plan, 'L02', { halo: true });
      const rooms = plan.rooms.filter((r) => r.level === 'L02' && !r.is_circulation);
      const vals = rooms.map((r, i) => { const [x, y] = toScreen(v, ...centroid(r.polygon)); return { text: `${i % 2 ? '+' : '−'}${(1 + i * 0.37).toFixed(1)}`, x, y: y + 12, weight: i }; });
      const tag = largestTagBox(-20, 2, 48, W, H, named.rects);
      expect(tag[0]).toBeGreaterThanOrEqual(0); expect(tag[1]).toBeGreaterThanOrEqual(0); expect(tag[2]).toBeLessThanOrEqual(W); expect(tag[3]).toBeLessThanOrEqual(H);
      const placed = placeValueLabels(vals, (t) => t.length * 6, [...named.rects, tag], W, H);
      expect(placed.length).toBeGreaterThan(0);
      const boxes = [...placed.map((p) => p.box), tag];
      const meet = (p: readonly number[], q: readonly number[]) => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1];
      for (let i = 0; i < boxes.length; i++) {
        const b0 = boxes[i];
        expect(b0[0] >= 0 && b0[1] >= 0 && b0[2] <= W && b0[3] <= H, `${name} box ${i}`).toBe(true);
        for (let j = i + 1; j < boxes.length; j++) expect(meet(b0, boxes[j]), `${name} ${i}×${j}`).toBe(false);
        for (const r of named.rects) expect(meet(b0, r), `${name} value ${i} over a room name`).toBe(false);
      }
    }
  });
});
