// Plan diagnosis (owner 2026-10-22) — the coding agent's own tests, not a gate file: the ranking rule (people affected ×
// time lost a day, then confidence), the trip-rate table behind "time lost", problem vs "what already works", the
// partner benchmark rule, the lift-bank and artefact exclusions, the confidence words, the café curve, and that every
// design move does something ("Test this" never a dead button).
// The model is built on the real ARCH540 B plan with a straight-line stand-in for the walk geometry (fast, exact
// numbers to assert against) and hand-set per-seed behaviour numbers.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { anchorsOf, centroid, distOf, loadPlan, resolveConfig, AMENITY_TAGS, type DesignRun, type DesignStatic, type Plan, type Pt, type RunRecord } from '@behavior-sim/sim-core';
import { buildModel, type DesignModel } from '../src/app/design/model';
import { findings as deriveFindings, type Finding } from '../src/app/design/findings';
import { scorecardRows } from '../src/ab/scorecard';
import type { Confidence } from '../src/app/design/confidence';
import type { RowRobustness } from '../src/ab/robustness';
import {
  abHeader, compareProblems, confWord, diagnose, occupancyCurve, occupancySpan, rankProblems, robustOf, singleHeader, tripRate, walksPerDay,
  TIER2_NOTE, NEW_PLAN_NOTE,
} from '../src/app/diagnosis/derive';

const raw = (name: string) => JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${name}.json`, import.meta.url), 'utf8'));
const CFG = resolveConfig({ preset: 'office', run: { seed: 1, walk_cell_m: 0.25, duration_s: 12 * 3600 }, occupancy: { k_meas: { default: 1, peak: 1 } } });
const V = 1.34;
const d = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Straight-line stand-in for the walk geometry: core = nearest lift / stair stop, amenity = nearest room centroid,
 *  exit = nearest stair stop; `scale` multiplies one tag's walks (the "other option" of a comparison). */
function synthStatic(plan: Plan, scale: Record<string, number> = {}): DesignStatic {
  const anchors = anchorsOf(plan), lv = plan.levels[0].id;
  const stops = plan.vertical_links.map((v) => ({ id: v.id, type: v.type, p: v.stops[0].point as Pt }));
  const stairs = stops.filter((s) => s.type === 'stair');
  const rows = anchors.map((a) => {
    const near = stops.reduce((b, s) => (d(a.point, s.p) < d(a.point, b.p) ? s : b), stops[0]), m = d(a.point, near.p) * (scale.core ?? 1);
    const ex = stairs.reduce((b, s) => (d(a.point, s.p) < d(a.point, b.p) ? s : b), stairs[0]);
    const trip = { m, s: m / V, levels: 0, via: [] as string[] };
    return { anchor: a.id, level: a.level, point: a.point, room: a.room, stair: { ...trip, ref: ex.id }, lift: null, core: { ...trip, ref: near.id, type: near.type as 'stair' | 'elevator' }, crosses_plate: false, exit: { m: d(a.point, ex.p), s: d(a.point, ex.p) / V, levels: 0, via: [], ref: ex.id, door: 'x' } };
  });
  const s = rows.map((r) => r.core.s), mm = rows.map((r) => r.core.m);
  const amenity = AMENITY_TAGS.flatMap((tag) => {
    const rooms = plan.rooms.filter((r) => r.tag === tag);
    if (!rooms.length) return [];
    const ar = anchors.map((a) => { const best = rooms.reduce((b, r) => (d(a.point, centroid(r.polygon)) < d(a.point, centroid(b.polygon)) ? r : b), rooms[0]); const m = d(a.point, centroid(best.polygon)) * (scale[tag] ?? 1); return { anchor: a.id, level: a.level, point: a.point, trip: { m, s: m / V, levels: 0, via: [], ref: best.id } }; });
    return [{ tag, rooms: rooms.map((r) => r.id), rows: ar, s: distOf(ar.map((r) => r.trip.s)), m: distOf(ar.map((r) => r.trip.m)), other_level_share: 0, unreachable: 0 }];
  });
  return { anchors, core: { rows, levels: [{ level: lv, anchors: rows.length, plate_len_m: 60, core_s: distOf(s), core_m: distOf(mm), stair_s: distOf(s), lift_s: distOf([]), crosses_plate_share: 0, exit_m: distOf(rows.map((r) => r.exit.m)) }] }, amenity } as unknown as DesignStatic;
}

interface Spec { arrived: number; cafePeak: number; held: Record<string, number>; lift: number; door: number; doorWaits: number; overRooms?: Record<string, number> }
function synthModel(plan: Plan, st: DesignStatic, s: Spec): DesignModel {
  const cafe = plan.rooms.find((r) => r.tag === 'cafe-kitchen')!.id, lv = plan.levels[0].id;
  const lifts = plan.vertical_links.filter((v) => v.type === 'elevator' && v.id.startsWith('el-a'));
  const door = plan.doors[1];
  const runs: DesignRun[] = [1, 2, 3, 4, 5].map((seed, i) => {
    const f = 1 + 0.01 * (i - 2);
    const el = (id: string, kind: 'lift' | 'door', at: Pt, ps: number, waits: number) => ({ id, kind, label: id, at: [{ level: lv, point: at }], waits, delay_ps: ps, mean_s: ps / waits, p95_s: 0, max_queue: 3, max_queue_t: 18000, ...(kind === 'door' ? { width_m: 0.9 } : {}) });
    return {
      seed, arrived_distinct: s.arrived,
      delays: [...lifts.map((v) => el(`${v.id}:${lv}`, 'lift', v.stops[0].point as Pt, (s.lift / lifts.length) * f, 40)), el(door.id, 'door', door.segment[0] as Pt, s.door * f, s.doorWaits)],
      vertical: { lift_trips: 0, stair_trips: 0, stair_share: NaN, lift_wait: { n: 0, mean: NaN, p90: NaN, max: NaN, p95: NaN } },
      encounters: { cells: [], totals: { planned: 0, chance: 0, copresence: 0 }, by_category: {} as never, person_hours: 1000 },
      crowding: plan.rooms.map((r) => { const peak = r.id === cafe ? s.cafePeak * f : (s.overRooms?.[r.id] ?? 0); return { room: r.id, tag: r.tag, level: r.level, peak, capacity: r.capacity, ratio: r.capacity ? peak / r.capacity : NaN, time_of_use_s: 0 }; }),
      metrics: {},
      held: { total_s: Object.values(s.held).reduce((a, b) => a + b, 0) * f, rooms: Object.entries(s.held).map(([room, sec]) => ({ room, level: lv, s: sec * f })), people: 10, bins: [], bin_s: 900 },
    } as unknown as DesignRun;
  });
  const records = runs.map((r) => ({ seed: r.seed, duration_s: 43200, summary: { per_space: {}, metrics: {} }, population: { arrived: s.arrived } })) as unknown as RunRecord[];
  return buildModel(plan, CFG, st, runs, records);
}

const conf = (cls: Confidence['cls']): Confidence => ({ cls, label: cls, drivers: [], assumptions: [], tip: '' });
const P = (id: string, score: number | null, people: number, cls: Confidence['cls'] = 'geometry', code = false) => ({ id, score, people, code, confidence: conf(cls), rank: 0 });

let plan: Plan, B: DesignModel, other: DesignModel;
const SPEC: Spec = { arrived: 270, cafePeak: 29, held: { 'L02-cafe': 5700, 'L02-wc-women': 9000, 'L02-open-e-n': 900 }, lift: 4000, door: 600, doorWaits: 50 };
beforeAll(() => {
  plan = loadPlan(raw('arch540-b-open-benching')) as Plan;
  B = synthModel(plan, synthStatic(plan), SPEC);
  // The "other option": the same plate with meeting rooms twice as close (so this plan is clearly worse on meetings).
  other = synthModel(plan, synthStatic(plan, { meeting: 0.5 }), { ...SPEC, cafePeak: 16 });
});

it('does not promise a seated-person benefit from a walkway in a room without seated destinations', () => {
  const room = 'L02-open-e-n';
  const withoutSeats = { ...B, plan: { ...B.plan, targets: B.plan.targets.filter(target => target.room !== room || !['desk', 'seat'].includes(target.type)) } };
  const problem = diagnose({ model: withoutSeats, name: 'No seated destinations' }).problems.find(p => p.id === `held-${room}`)!;
  expect(problem).toBeDefined();
  expect(problem.moves.some(move => move.action?.kind === 'element')).toBe(false);
  const walkway = problem.moves.find(move => move.action?.kind === 'plan-edit' && move.action.template === 'clear-walkway')!;
  expect(walkway).toBeDefined();
  expect(walkway.effect).not.toMatch(/seated|stops clashing/i);
  expect(walkway.effect).toContain('must be measured');
});

describe('ranking rule: people affected × time lost a day, then confidence', () => {
  it('diag.rank_code_first_then_person_minutes_then_confidence_then_id', () => {
    const ps = rankProblems([P('b', 3000, 10, 'assumption'), P('a', 3010, 270, 'geometry'), P('c', 2000, 5), P('egress', null, 3, 'geometry', true), P('z', null, 40), P('y', null, 41, 'assumption'), P('d', 6000, 1, 'assumption')]);
    // egress (code) first; 6000 ps = 100 min; 3010 and 3000 both round to 50 person-minutes → geometry before assumption;
    // quantified before not quantified; not quantified by people.
    expect(ps.map((p) => p.id)).toEqual(['egress', 'd', 'a', 'b', 'c', 'y', 'z']);
    expect(ps.map((p) => p.rank)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // Same person-minutes and class → id.
    expect(compareProblems(P('x1', 600, 1), P('x2', 629, 9))).toBeLessThan(0);
  });

  it('diag.trip_rates_have_sources', () => {
    for (const k of ['core', 'wc', 'cafe-kitchen', 'print-aux', 'meeting', 'amenity']) {
      const r = tripRate(CFG, k);
      expect(r.perDay).toBeGreaterThan(0);
      expect(r.source.length).toBeGreaterThan(10);
    }
    expect(tripRate(CFG, 'wc')).toMatchObject({ perDay: 2.8, assumption: false });
    expect(tripRate(CFG, 'cafe-kitchen').perDay).toBeCloseTo(3.8 + 0.9 * 0.3, 9);
    // Step 2 (§11.5): the meeting rate is the office library's diagnosis-only `meeting_visits_per_day` (1, A).
    expect(tripRate(CFG, 'meeting').perDay).toBe(1);
    expect(tripRate(CFG, 'core')).toMatchObject({ perDay: 2 + 2 * 0.9 * 0.25, oneWay: true });
    expect(walksPerDay(tripRate(CFG, 'wc'))).toBeCloseTo(5.6, 9);
  });
});

describe('problem cards', () => {
  it('diag.cafe_score_is_held_time_and_people_who_arrived', () => {
    const d = diagnose({ model: B, name: 'B' });
    const c = d.problems.find((p) => p.kind === 'cafe')!;
    expect(c).toBeTruthy();
    expect(c.people).toBeCloseTo(270, 6);
    expect(c.score).toBeCloseTo(B.held!.find((h) => h.room === 'L02-cafe')!.stat.mean, 6);
    expect(c.perPerson_s! * c.people).toBeCloseTo(c.score!, 6);
    expect(c.title).toMatch(/too small/);
    expect(c.chart).toBeUndefined();
    expect(c.why).not.toMatch(/{{|roughly/);
    // With the occupancy curve: the chart and the clock span of the peak.
    const curve = [0, 5, 25, 31, 12].map((n, i) => ({ t_s: 450 + 900 * i, n }));
    const c2 = diagnose({ model: B, name: 'B', cafeCurve: { curve, seeds: 5 } }).problems.find((p) => p.kind === 'cafe')!;
    expect(c2.chart).toMatchObject({ room: 'L02-cafe', seats: B.cafe!.seats, seeds: 5 });
    expect(c2.why).toContain('roughly **07:30–08:00**');
    expect(c.confidence.cls).toBe('assumption');
  });

  it('diag.artefacts_and_lift_banks_are_not_cards', () => {
    const d = diagnose({ model: B, name: 'B' });
    // Held time in a WC is the WC-point artefact; a lift bank is a lift-spec matter.
    expect(d.problems.some((p) => p.id.includes('wc-women'))).toBe(false);
    expect(d.problems.some((p) => p.id.includes('el-a'))).toBe(false);
    expect(d.works.some((w) => /^Lift queue/.test(w.head))).toBe(true);
    // The door queue is a card: people = waits a day, score = time lost there.
    const q = d.problems.find((p) => p.kind === 'queue')!;
    expect(q.people).toBeCloseTo(50, 6);
    expect(q.score).toBeCloseTo(600, 6);
    // The held through-route is a card with a preloaded screen.
    const h = d.problems.find((p) => p.id === 'held-L02-open-e-n')!;
    expect(h.score).toBeCloseTo(900, 6);
    expect(h.moves[0].action).toMatchObject({ kind: 'element', preset: 'screen', level: 'L02' });
  });

  it('diag.cards_are_findings_or_partner_benchmarks_and_ranked', () => {
    const fs = deriveFindings(B);
    const d = diagnose({ model: B, findings: fs, name: 'B' });
    const real = new Set(fs.filter((f) => !f.artefact && !f.immaterial).map((f) => f.id));
    for (const p of d.problems) for (const id of p.findings) expect(real.has(id)).toBe(true);
    for (let i = 1; i < d.problems.length; i++) expect(compareProblems(d.problems[i - 1], d.problems[i])).toBeLessThanOrEqual(0);
    expect(d.problems.map((p) => p.rank)).toEqual(d.problems.map((_, i) => i + 1));
  });

  it('diag.partner_worse_walk_is_a_card_and_a_flagged_walk_stays_when_same', () => {
    const rows = scorecardRows(other, B);
    // Meeting rooms: this plan's walks are twice the other's → clearly and materially worse → a card, benchmarked on it.
    const fake: Finding = { id: 'amenity-far-wc', q: 3, severity: 2, text: '', number: '', certainty: 'geometry', lever: '', thresholds: [], evidence: '' };
    const d = diagnose({ model: B, findings: [...deriveFindings(B), fake], name: 'B', other: { model: other, name: 'A' }, rows });
    const meet = d.problems.find((p) => p.id === 'amenity-meeting')!;
    expect(meet).toBeTruthy();
    expect(meet.findings).toEqual([]);
    expect(meet.bench[0]).toMatch(/^A: /);
    expect(meet.why).toMatch(/Every desk in A is within/);
    expect(meet.rankBasis).toMatch(/assumption/);
    // WC walks are identical in both (≈ same): the flagged WC finding is still a problem, not "works".
    expect(rows.find((r) => r.key === 'amenity_wc_mean_s')!.d.material).toBe(false);
    expect(d.problems.some((p) => p.id === 'amenity-wc')).toBe(true);
    expect(d.works.some((w) => /^Wc|^WC/.test(w.head))).toBe(false);
  });

  it('diag.every_move_acts_or_says_no_change', () => {
    const d = diagnose({ model: B, name: 'B', other: { model: other, name: 'A' }, rows: scorecardRows(other, B) });
    expect(d.problems.length).toBeGreaterThan(2);
    for (const p of d.problems) {
      expect(p.moves.length).toBeGreaterThan(0);
      expect(p.moves.length).toBeLessThanOrEqual(3);
      expect(p.bench.length).toBeGreaterThan(0);
      for (const mv of p.moves) {
        // Tier 2 (owner 2026-10-22): a plan-edit move names its template and params; a new-plan move carries its note;
        // step 3 retires Move.manual: a move with no action is "No change needed".
        if (!mv.action) expect(mv.title).toMatch(/^No change/);
        else if (mv.action.kind === 'plan-edit') { expect(typeof mv.action.template).toBe('string'); expect(mv.action.params).toBeTypeOf('object'); }
        else if (mv.action.kind === 'new-plan') expect(mv.action.note).toBe(NEW_PLAN_NOTE);
        else { expect(mv.action.kind).toBe('element'); if (mv.action.kind === 'element') expect(mv.action.segment).toHaveLength(2); }
        if (mv.action) expect(mv.effect).toMatch(/estimated/);
      }
    }
  });
});

describe('result tiers and old caches', () => {
  it('diag.geometry_tier_has_geometry_cards_only', () => {
    const g = buildModel(plan, CFG, synthStatic(plan), [], []);
    const d = diagnose({ model: g, name: 'B' });
    expect(d.simulated).toBe(false);
    expect(d.seeds).toBe('plan geometry');
    for (const p of d.problems) expect(['core', 'amenity', 'egress']).toContain(p.kind);
    expect(d.works.some((w) => /Lift|queue|Seated rooms|seats$/.test(w.head))).toBe(false);
    expect(d.works.some((w) => w.head === 'Exits within code')).toBe(true);
  });

  it('diag.quick_look_and_unknown_arrivals', () => {
    const one = buildModel(plan, CFG, B.static, B.runs.slice(0, 1), B.records.slice(0, 1));
    expect(diagnose({ model: one, name: 'B' }).seeds).toBe('1 simulated day');
    // A model restored from a cache written before people-who-arrived existed: no NaN reaches the ranking.
    const old = { ...B, people: { ...B.people, arrived_distinct: B.people.arrived_distinct.map(() => NaN) } };
    const d = diagnose({ model: old, name: 'B' });
    for (const p of d.problems) { expect(Number.isFinite(p.people)).toBe(true); if (p.score !== null) expect(Number.isFinite(p.score)).toBe(true); }
    for (let i = 1; i < d.problems.length; i++) expect(compareProblems(d.problems[i - 1], d.problems[i])).toBeLessThanOrEqual(0);
  });
});

describe('header and confidence words', () => {
  it('diag.confidence_words', () => {
    expect(confWord('geometry', null)).toBe('High');
    expect(confWord('geometry', { status: 'holds', text: '' })).toBe('High');
    expect(confWord('assumption', { status: 'holds', text: '' })).toBe('Medium');
    expect(confWord('sourced', { status: 'holds', text: '' })).toBe('Medium');
    expect(confWord('assumption', { status: 'depends', text: '' })).toBe('Low');
    expect(confWord('geometry', { status: 'depends', text: '' })).toBe('Low');
    expect(confWord('assumption', null)).toBe('');
  });

  it('diag.robustness_of_a_card', () => {
    const r = (key: string, status: RowRobustness['status'], flips: RowRobustness['flips'] = []): [string, RowRobustness] => [key, { key, status, base: 'worse', flips, tested: 9, finished: 9, total: 9 }];
    const m = new Map([r('a', 'holds'), r('b', 'holds'), r('c', 'depends', [{ variant: 'v', assumption: 'speed', label: '', to: 'same' }])]);
    expect(robustOf(['a', 'b'], m)).toEqual({ status: 'holds', text: 'holds under all 9 tested assumptions' });
    expect(robustOf(['a', 'c'], m)!.status).toBe('depends');
    expect(robustOf(['a', 'c'], m)!.text).toMatch(/^depends on /);
    expect(robustOf(['zzz'], m)).toBeNull();
    expect(robustOf(['a'], null)).toBeNull();
  });

  it('diag.ab_header_capacity_recommendation_tradeoffs', () => {
    const rows = scorecardRows(other, B);
    const dB = diagnose({ model: B, name: 'B', other: { model: other, name: 'A' }, rows });
    const dA = diagnose({ model: other, name: 'A', other: { model: B, name: 'B' }, rows: scorecardRows(B, other) });
    const h = abHeader({ model: B, name: 'B', diag: dB }, { model: other, name: 'A', diag: dA }, rows);
    // Same plate, same desks.
    expect(h.capacity).toMatch(/^Both fit about the same desks on the same plate/);
    expect(h.trades.length).toBeGreaterThan(0);
    expect(h.trades.length).toBeLessThanOrEqual(3);
    expect(h.trades.some((t) => t.topic === 'Meeting rooms')).toBe(true);
    expect(h.levels[0].word).toBe('High');
    expect(h.recommendation.length).toBeGreaterThan(20);
    const s = singleHeader('B', dB);
    expect(s.capacity).toMatch(/^B: \d+ desks · /);
    expect(s.recommendation).toMatch(/^Top issue: /);
  });
});

describe('café curve', () => {
  it('diag.occupancy_curve_and_span', () => {
    const seed = (ns: number[]) => ns.map((n, i) => ({ t_s: 450 + 900 * i, per_space: { cafe: n, other: 99 } }));
    const c = occupancyCurve([seed([0, 10, 22, 30, 12]), seed([0, 12, 18, 30, 8])], ['cafe']);
    expect(c.map((x) => x.n)).toEqual([0, 11, 20, 30, 10]);
    const sp = occupancySpan(c, 20, CFG);
    // Snapshots 2 and 3 (t = 2250 s, 3150 s) are at or over 20: 07:00 + (2250 − 450) s … 07:00 + (3150 + 450) s.
    expect(sp).toEqual(['07:30', '08:00']);
    expect(occupancyCurve([], ['cafe'])).toEqual([]);
  });
});
