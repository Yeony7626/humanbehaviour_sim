// P6 visual review round 3 (coding agent, not a gate file): per-person rows on people who arrived (R3-FIX3), presence
// field per seed and day (R3-FIX3 i), one mean ± CI formatter (R3-FIX3 ii), the "+N" legend line from a drawn cluster
// (R3-FIX1c), core callout clicks (R3-FIX1e), the scale stamp and one busiest-link definition (R3-FIX4a/b), the callout
// gutter (R3-FIX4d), captions from what is drawn (R3-FIX5a), WC cells out of the encounter scale (R3-FIX7), fixed walk
// bins and the better/worse hue (R3-FIX8), flow routes that never cross a wall (R3-FIX9), the A|B clip (R3-FIX10).
import { describe, expect, it } from 'vitest';
import type { LevelMeta, Plan } from '@behavior-sim/sim-core';
import { deltaUnit, hasPerPerson, perPersonUnit, perSeed } from '../src/ab/AbView';
import { aggregateDelta, BETTER_WORSE, cellRoomIndex, deltaFill, MORE_LESS, presenceField, seqTop, topCell } from '../src/layers/delta';
import { clusterHint, encScaleTop, WALK_BINS_S, walkColour, walkScaleFor, type Hit } from '../src/layers/design';
import { crossesWall, fixedObstacles, flowRoutes, gutterCallouts, hiddenLinks, wallIndex } from '../src/layers/movement';
import { dispatchClick, hitAt } from '../src/view/interact';
import { fmtStat, statOf } from '../src/app/design/stats';
import { metricDefs, PS_DAY, runScalars, type DesignModel } from '../src/app/design/model';
import { FlowController, scaleView } from '../src/app/flow/controller';
import type { FlowLevelView, FlowSet, FlowView } from '../src/app/flow/model';
import { busiestLink, linkIn } from '../src/app/flow/links';
import { toggleChip, soFarToast } from '../src/app/flow/FlowControls';
import { captionOf } from '../src/app/ViewPanels';
import { SECTORS } from '@behavior-sim/sim-core';

describe('R3-FIX3 per person who arrived', () => {
  it('scorecard.per_arrived_person_paired_per_seed', () => {
    // Queueing totals of three seeds over the people who arrived in each seed, paired per seed.
    expect(perSeed([2030, 1950, 2100], [263, 260, 266])).toEqual([2030 / 263, 1950 / 260, 2100 / 266]);
    expect(perSeed([10, 20], [0, NaN]).every(Number.isNaN)).toBe(true);
    // Round 5 (R5-FIX9): plain words, never "p·s".
    expect(perPersonUnit(PS_DAY)).toBe('s lost a day per person');
    const defs = metricDefs([]);
    const by = (k: string) => defs.find((d) => d.key === k)!;
    expect(hasPerPerson(by('queue_delay_total_ps'))).toBe(true);
    // Already per area: no per-person companion ("Interacting per 100 m² per present person" is gone).
    // Owner decision 2026-10-20 (item 1): "people sitting near a teammate per 100 m²" is dropped until validated.
    expect(defs.some((d) => d.key === 'copresence_per_100m2')).toBe(false);
    expect(hasPerPerson(by('queue_wait_mean_s'))).toBe(false);
    expect(deltaUnit(by('copresence_share'))).toBe(' percentage points'); // R5-FIX9 plain words
    expect(deltaUnit(by('queue_max'))).toBe('');
    // The informational non-WC row: no verdict direction, never a finding.
    const nw = by('encounters_nonwc_per_ph');
    expect(nw.info).toBe(true);
    expect(nw.better).toBeUndefined();
  });

  it('format.one_mean_ci_formatter', () => {
    // Round 4 (R4-FIX6c) replaces the round-3 rule: the mean to 3 significant figures, the CI at the mean's decimal place;
    // people to 1 decimal. One formatter for the Denominators and the scorecard.
    const s = { n: 5, mean: 69.9161, sd: 0.06, ci: 0.0803, exact: false };
    expect(fmtStat(s, '', 1)).toBe('69.9 ± 0.1');
    expect(fmtStat({ ...s, mean: 263.2, ci: 3.14 }, '', 1)).toBe('263 ± 3');
    expect(fmtStat({ ...s, mean: 263.2, ci: 3.14 }, 'people', 1)).toBe('263.2 ± 3.1 people');
    expect(fmtStat(statOf([263, 261, 266, 262, 264]), '', 1)).toMatch(/^263 ± \d$/);
  });

  it('presence.two_seeds_stationary_agent_mean_per_day', () => {
    // One agent standing still in walk cell (1, 1) (0.5 m cells, centre 0.75, 0.75) all day: seed 1 for 10 h, seed 2 for
    // 12 h. The 1 m delta grid holds person-hours per m² per day, the mean over the two seeds: (10 + 12) / 2 = 11.
    const meta: LevelMeta = { id: 'L00', origin_xy: [0, 0], cols: 4, rows: 4, cell_m: 0.5 };
    const acc = (s: number) => { const a = new Float32Array(16); a[1 * 4 + 1] = s; return { levels: [meta], acc: { 'density:L00': a } }; };
    const g = { x0: 0, y0: 0, cell: 1, cols: 2, rows: 2 };
    const f = presenceField([acc(36000), acc(43200)], 'L00', g);
    expect(f[0]).toBeCloseTo(11, 9);
    expect(f[1] + f[2] + f[3]).toBe(0);
    expect(topCell(f)).toEqual({ i: 0, v: f[0] });
    // The A/B ramp top is the 98th percentile of the non-zero cells, outside the mask.
    expect(seqTop([f])).toBeCloseTo(11, 9);
    expect(seqTop([f], Uint8Array.from([1, 0, 0, 0]))).toBe(0);
  });
});

describe('R3-FIX1 controls that explain themselves', () => {
  it('legend.cluster_hint_from_drawn_cluster', () => {
    expect(clusterHint([])).toBe('');
    // Round 5 (R5-FIX3) words: "+N more pins here (click to fan out)".
    expect(clusterHint([{ lead: 5, more: 1, ids: ['a', 'b'], key: 'a' }])).toBe('#5 +1: +1 more pin here (click to fan out)');
    expect(clusterHint([{ lead: 2, more: 3, ids: ['a', 'b', 'c', 'd'], key: 'a' }])).toContain('+3 more pins here');
  });

  it('click.core_callout_box', () => {
    const core: Hit = { x: 500, y: 100, r: 20, box: [440, 80, 560, 120], text: 'Lift bank A–D', kind: 'core', key: 'A+B+C+D', lines: ['Lift bank A–D: 4 cars', 'mean wait 13.8 s'] };
    // Anywhere in the box (even 55 px from its centre) is the callout; outside the box is not.
    expect(hitAt([core], 446, 84)).toBe(core);
    expect(hitAt([core], 600, 100)).toBeNull();
    expect(dispatchClick(core, null, 0, 0)).toEqual({ type: 'core', key: 'A+B+C+D', title: 'Lift bank A–D: 4 cars', lines: ['mean wait 13.8 s'], x: 500, y: 100 });
  });
});

// --- Flow --------------------------------------------------------------------------------------------------------
const st = (mean: number) => ({ n: 5, mean, sd: 1, ci: 2, exact: false });
function lv(counts: number[]): FlowLevelView {
  const n = counts.length;
  return { id: 'L00', x0: 0, y0: 0, cols: n, rows: 1, cell: 2, counts, dir: new Float32Array(n * 2), pos: new Float32Array(n * 2), tot: new Float32Array(n) };
}
function view(window: 'peak' | 'day', t0: number, t1: number, counts: number[], doors: [string, number, number][]): FlowView {
  return { window, t0, t1, per: window === 'peak' ? 'hour' : 'day', n: 5, seeds: [1, 2, 3, 4, 5], levels: [lv(counts)],
    doors: new Map(doors.map(([id, ab, ba]) => [id, { ab: st(ab), ba: st(ba) }])), ribbons: [], flowMax: Math.max(...counts, ...doors.flatMap((d) => [d[1], d[2]])), ribbonMax: 0 };
}

describe('R3-FIX4 / R3-FIX5 flow stamp, busiest link, captions', () => {
  // Peak hour: busiest link 30 /h (index 0), a door arrow of 40 /h sets the scale top. Whole day 12 h: link 0 carries 120
  // a day (10 /h), link 1 carries 240 a day (20 /h, the day's own busiest).
  const peak = view('peak', 3600 * 5, 3600 * 6, [30, 6], [['d1', 40, 10]]);
  const day = view('day', 0, 12 * 3600, [120, 240], [['d1', 96, 48]]);
  const set: FlowSet = { n: 5, seeds: [1, 2, 3, 4, 5], cell_m: 2, bin_s: 300, peak: { t0: peak.t0, t1: peak.t1 }, views: { peak, day } };

  it('flow.stamp_two_values_never_day_mean_on_peak', () => {
    const c = new FlowController();
    c.update({ set });
    const [a, b] = c.stampLines();
    // Round 5 (R5-FIX5): the stamp names the one busiest item; without a plan, the busiest corridor link.
    expect(a).toBe('busiest = 30 people/h: the busiest corridor'); // the busiest link, one definition with the readout
    expect(a).not.toContain('day mean');
    // Round 4 (R4-FIX4b): the line scale top comes from the lines only (the door arrow of 40 has its own scale).
    expect(b).toBe('line scale top = 30 (line: L00, peak hour)');
    c.update({ mode: 'day' });
    const [x, y] = c.stampLines();
    expect(x).toBe('busiest = 20 people/h (day mean): the busiest corridor');
    expect(y).toBe('line scale fixed to the peak-hour top 30');
  });

  it('flow.one_busiest_link_definition', () => {
    const l = busiestLink(peak)!;
    expect(l.n).toBe(30);
    expect(l.j).toBe(0);
    expect(linkIn(day, l)).toBe(120);
    const c = new FlowController();
    c.update({ set });
    const pv = c.peakVsDay()!;
    expect(pv.peak).toBe(30); // busiest link of the peak hour
    expect(pv.dayMean).toBeCloseTo(10, 9); // the same link's day mean
    expect(pv.dayBest).toBeCloseTo(20, 9); // the busiest link of the day window
    expect(pv.hourShare).toBeCloseTo(1 / 12, 9);
    expect(toggleChip(c, 'peak', 'day')).toBe(`busiest link 30 → 20 /h (−33 %) · peak hour carries ${Math.round((100 * 50) / 144)} % of the day vs 8.3 % for an average hour`);
    expect(toggleChip(c, 'peak', 'clock')).toBe('');
    expect(soFarToast(c)).toBe('Now showing day 1 counts so far, not the 5-day average'); // UX loop 1 (R6a): days, not seeds
  });

  it('caption.describes_what_is_drawn', () => {
    expect(captionOf('replay', null, 9900, 25200, 1, 5, { field: 'dwell', window: 'run', excludeDesks: true })).toBe('Dwell: hours spent per m² over the whole run (day 1), own desks left out; darker = people linger.');
    expect(captionOf('replay', null, 10080, 25200, 1, 5, { field: 'los', window: 'run' })).toBe('How crowded it is around each standing person at 09:48 (day 1): A = free … F = jammed.'); // plain wording (R4-FIX2d)
    expect(captionOf('flow', null, 0, 25200, 1, 5)).toBe('Flow appears when the simulation finishes.'); // UX loop 1 (R6a)
    const c = new FlowController();
    c.update({ set });
    c.setShow({ lines: false, doors: false, ribbons: true });
    // Round 4 (R4-FIX4c): with ribbons only, caption and badge read "trips/day from desk zones · 5-seed mean".
    expect(captionOf('flow', c, 0, 25200, 1, 5)).toBe('Ribbons: trips/day from desk zones · 5-day average.'); // UX loop 1 (R6a)
    expect(c.windowBadge()).toBe('trips/day from desk zones · 5-day average'); // UX loop 1 (R6a)
  });

  it('flow.per_100_arrived_scale', () => {
    const v = scaleView(peak, 100 / 263);
    expect(v.levels[0].counts[0]).toBeCloseTo((30 * 100) / 263, 9);
    expect(v.doors.get('d1')!.ab.mean).toBeCloseTo((40 * 100) / 263, 9);
    expect(scaleView(peak, 1)).toBe(peak);
    const c = new FlowController();
    c.update({ set, norm: 0.5, normLabel: ' per 100 arrived' });
    expect(c.baseScale().flowMax).toBe(15); // lines only (R4-FIX4b): 30 × 0.5
    expect(c.baseScale().doorMax).toBe(20); // the door arrows' own top: 40 × 0.5
    expect(c.unit()).toBe('people/h per 100 arrived');
    // The A|B clip: links under the floor are counted, with their share of all link entries.
    expect(hiddenLinks(peak, 10)).toEqual({ n: 1, share: 6 / 36 });
  });

  it('flow.callouts_in_a_gutter_clear_of_obstacles', () => {
    const W = 900, H = 600, plate: [number, number, number, number] = [40, 40, 640, 560];
    const anchors = [300, 120, 140, 160, 500, 20].map((y, i) => ({ x: 200 + 50 * i, y, w: 180, h: 46 }));
    const obs = fixedObstacles(W, H);
    const out = gutterCallouts(anchors, plate, W, H, obs);
    const boxes = out.filter((b): b is NonNullable<typeof b> => !!b).map((b) => b.box);
    expect(boxes.length).toBeGreaterThanOrEqual(4);
    const ov = (a: number[], b: number[]) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
    for (const b of boxes) {
      expect(b[0]).toBeGreaterThanOrEqual(plate[2]); // outside the plate, right-hand gutter
      for (const o of obs) expect(ov(b, o)).toBe(false);
      for (const c of boxes) if (c !== b) expect(ov(b, c)).toBe(false);
    }
    // Ordered by the doors' screen y.
    const ys = out.map((b, i) => (b ? [anchors[i].y, b.box[1]] : null)).filter((x): x is number[] => !!x).sort((p, q) => p[0] - q[0]);
    for (let i = 1; i < ys.length; i++) expect(ys[i][1]).toBeGreaterThan(ys[i - 1][1]);
  });
});

describe('R3-FIX9 routes never cross a wall', () => {
  // Two rooms side by side, the wall at x = 4 with one door at y 4.5–5.5; a 2 m flow grid (5 × 5 cells).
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
  const put = (col: number, row: number, y: number) => {
    const j = (row * cols + col) * SECTORS; // sector 0 = +x
    (L.counts as Float64Array)[j] = 10; L.dir[j * 2] = 10; L.tot[j] = 10; L.pos[j * 2] = (col * 2 + 1) * 10; L.pos[j * 2 + 1] = y * 10;
  };
  for (let c = 0; c < cols; c++) { put(c, 0, 1); put(c, 2, 5); }

  it('walls.door_spans_cut_out', () => {
    const W = wallIndex(plan, 'L00');
    expect(crossesWall(W, 3, 1, 5, 1)).toBe(true); // through the wall
    expect(crossesWall(W, 3, 5, 5, 5)).toBe(false); // through the door
    expect(crossesWall(W, 1, 1, 3, 1)).toBe(false); // inside one room
  });

  it('routes.continuous_through_doors_broken_at_walls', () => {
    const W = wallIndex(plan, 'L00');
    const routes = flowRoutes(plan, L, 10, 1);
    for (const r of routes) for (let i = 0; i + 3 < r.pts.length; i += 2) expect(crossesWall(W, r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3])).toBe(false);
    // Row y = 5 runs through the door as one route from x < 2 to x > 8.
    const door = routes.find((r) => r.pts.some((_, i) => i % 2 === 1 && r.pts[i] === 5));
    expect(door).toBeDefined();
    const xs = door!.pts.filter((_, i) => i % 2 === 0);
    expect(Math.min(...xs)).toBeLessThan(2);
    expect(Math.max(...xs)).toBeGreaterThan(8);
    // Row y = 1 meets the wall 4 m from the door: two routes, one per room, never a chord through the wall.
    const low = routes.filter((r) => r.pts.every((_, i) => i % 2 === 0 || r.pts[i] < 3));
    expect(low.length).toBe(2);
  });
});

describe('R3-FIX7 / R3-FIX8 encounter scale and colour meaning', () => {
  it('encounters.wc_cells_never_set_the_scale', () => {
    const plan = { rooms: [{ id: 'wc', level: 'L00', tag: 'wc', polygon: [[0, 0], [2, 0], [2, 2], [0, 2]] }, { id: 'cor', level: 'L00', tag: 'corridor', polygon: [[2, 0], [20, 0], [20, 2], [2, 2]] }] };
    const enc = [{ level: 'L00', x0: 0, y0: 0, planned: 90, chance: 10, copresence: 0 }, ...Array.from({ length: 10 }, (_, i) => ({ level: 'L00', x0: 3 + i, y0: 0, planned: i + 1, chance: 0, copresence: 0 }))];
    const m = { plan, enc } as unknown as DesignModel;
    const top = encScaleTop(m, 'pc');
    expect(top).toBeLessThanOrEqual(10);
    expect(top).toBeGreaterThanOrEqual(9); // the WC cell (100) is left out
  });

  it('encounters.non_wc_per_person_hour_row', () => {
    const plan = { rooms: [{ id: 'wc', level: 'L00', tag: 'wc', is_circulation: false, polygon: [] }, { id: 'c', level: 'L00', tag: 'corridor', is_circulation: true, polygon: [] }] } as unknown as Plan;
    const r = { vertical: { lift_wait: { mean: NaN, p95: NaN }, stair_share: NaN, lift_trips: 0, stair_trips: 0 }, delays: [], metrics: {}, crowding: [],
      encounters: { person_hours: 100, totals: { planned: 60, chance: 20, copresence: 0, candidate: 0 }, by_category: { circulation: { planned: 0, chance: 0, copresence: 0 } }, cells: [{ room: 'wc', planned: 50, chance: 10, copresence: 0 }, { room: 'c', planned: 10, chance: 10, copresence: 0 }] } };
    const out = runScalars(r as never, plan);
    expect(out.encounters_per_ph).toBeCloseTo(0.8, 9);
    expect(out.encounters_nonwc_per_ph).toBeCloseTo(0.2, 9);
  });

  it('walk.fixed_absolute_bins', () => {
    const core = walkScaleFor([3, 50], 1), am = walkScaleFor([3, 50], 3);
    expect(core.edges).toEqual([...WALK_BINS_S.core]);
    expect(core.labels).toEqual(['< 10', '10–15', '15–20', '20–25', '≥ 25']);
    expect(am.labels).toEqual(['< 10', '10–15', '15–20', '20–30', '30–40', '≥ 40']);
    // The same walk gets the same colour whatever else is in the plan.
    expect(walkColour(walkScaleFor([12], 1), 12)).toBe(walkColour(walkScaleFor([12, 40, 41, 42], 1), 12));
    // The relative toggle still gives this plan's quantiles.
    expect(walkScaleFor([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 1, true).edges).not.toEqual([...WALK_BINS_S.core]);
  });

  it('delta.hue_means_better_or_worse_for_b', () => {
    // Walk to core (lower is better): −3 s is better for B → blue end; +3 s worse → orange end.
    expect(deltaFill(-3, 3, 'lower')).toBe(BETTER_WORSE[0]);
    expect(deltaFill(3, 3, 'lower')).toBe(BETTER_WORSE[BETTER_WORSE.length - 1]);
    // Encounters (higher is better): +3 is better for B → blue, whatever the sign.
    expect(deltaFill(3, 3, 'higher')).toBe(BETTER_WORSE[0]);
    // Presence is descriptive: its own neutral pair.
    expect(deltaFill(3, 3, null)).toBe(MORE_LESS[MORE_LESS.length - 1]);
    expect(deltaFill(-3, 3, null)).toBe(MORE_LESS[0]);
  });

  it('delta.aggregated_to_rooms_or_zones', () => {
    const g = { x0: 0, y0: 0, cell: 1, cols: 4, rows: 2 };
    const rooms = [{ id: 'r1', label: 'Coffee Bar', polygon: [[0, 0], [2, 0], [2, 2], [0, 2]] as [number, number][] }];
    const idx = cellRoomIndex(g, rooms);
    const d = Float64Array.from([1, 3, 5, 0, 1, 3, 0, 0]);
    const mean = aggregateDelta(d, g, rooms, idx, 'mean', 15, (r) => r.label ?? r.id);
    const room = mean.find((a) => a.key === 'r:r1')!;
    expect(room.name).toBe('Coffee Bar');
    expect(room.value).toBeCloseTo(2, 9); // (1 + 3 + 1 + 3) / 4 cells
    const zone = mean.find((a) => a.key.startsWith('z:'))!;
    expect(zone.value).toBeCloseTo(5, 9); // the only non-zero cell outside a room
    const sum = aggregateDelta(d, g, rooms, idx, 'sum', 15, (r) => r.id);
    expect(sum.find((a) => a.key === 'r:r1')!.value).toBe(8);
  });
});
