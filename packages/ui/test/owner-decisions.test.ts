// Coding-agent tests, not a gate file: the owner's decisions of 2026-10-20 ("Accept all 8") on the design review —
// Q4 headline and verdict basis (1), materiality band (2), held in a crowd (3), café peak ÷ seats and the plain A/B
// summary (4), one-place rooms (5), per-arrived-person basis and the density row (6), lift-only ARCH540 arrivals (7) and
// the Q1 egress code check (8).
// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { centroid, designStatic, loadPlan, resolveConfig, type DesignRun, type DesignStatic, type Plan, type RunRecord } from '@behavior-sim/sim-core';
import { buildModel, CHIP_PITCH, metricDefs, type DesignModel } from '../src/app/design/model';
import { answerOf, egressOf, findings } from '../src/app/design/findings';
import { material, Q4_INTERIM, Q4_VERDICT_BASIS, THRESHOLDS } from '../src/app/design/thresholds';
import { rowVerdict, sameMark, scorecardRows, summaryLines, summaryPicks } from '../src/ab/scorecard';
import { ringEgress } from '../src/layers/design';

const HERE = import.meta.url;
const raw = (name: string) => JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${name}.json`, HERE), 'utf8'));
const fixture = (name: string) => loadPlan(raw(name)) as Plan;
const CFG = resolveConfig({ preset: 'office', run: { seed: 1, walk_cell_m: 0.25, duration_s: 12 * 3600 }, occupancy: { k_meas: { default: 1, peak: 1 } } });

interface Spec { arrived: number; cafePeak: number; officePeak: number; held: Record<string, number>; nonwcPh: number; present: number }
function model(plan: Plan, st: DesignStatic, s: Spec): DesignModel {
  const cafe = plan.rooms.find((r) => r.tag === 'cafe-kitchen')!.id, offices = plan.rooms.filter((r) => r.tag === 'cellular' && r.capacity <= 1).slice(0, 3).map((r) => r.id);
  const wc = plan.rooms.find((r) => r.tag === 'wc')!.id, corr = plan.rooms.find((r) => r.is_circulation && r.tag === 'corridor')!.id;
  const runs: DesignRun[] = [1, 2, 3, 4, 5].map((seed, i) => {
    const f = 1 + 0.02 * (i - 2), ph = 1000;
    const nonwc = s.nonwcPh * ph * f, inwc = 5 * nonwc;
    const cells = [{ room: corr, chance: nonwc }, { room: wc, chance: inwc }].map((c) => { const p = centroid(plan.rooms.find((r) => r.id === c.room)!.polygon); return { level: 'L02', cell: 0, x: p[0], y: p[1], room: c.room, category: c.room === corr ? 'circulation' : 'amenity', planned: 0, chance: c.chance, copresence: 2 }; });
    const zero = { planned: 0, chance: 0, copresence: 0 };
    return {
      seed, arrived_distinct: s.arrived, delays: [],
      vertical: { lift_trips: 0, stair_trips: 0, stair_share: NaN, lift_wait: { n: 0, mean: NaN, p90: NaN, max: NaN, p95: NaN } },
      encounters: { cells: cells as never, totals: { planned: 0, chance: nonwc + inwc, copresence: 4 }, by_category: { circulation: { ...zero, chance: nonwc }, workspace: zero, amenity: { ...zero, chance: inwc }, meeting: zero, other: zero }, person_hours: ph },
      crowding: plan.rooms.map((r) => { const peak = r.id === cafe ? s.cafePeak * f : offices.includes(r.id) ? s.officePeak : 0; return { room: r.id, tag: r.tag, level: r.level, peak, capacity: r.capacity, ratio: r.capacity ? peak / r.capacity : NaN, time_of_use_s: 0 }; }),
      metrics: { copresence_share: 0.2 * f },
      held: { total_s: Object.values(s.held).reduce((a, b) => a + b, 0) * f, rooms: Object.entries(s.held).map(([room, sec]) => ({ room, level: 'L02', s: sec * f })), people: 10, bins: [], bin_s: 900 },
    };
  });
  const records = runs.map((r) => ({ seed: r.seed, duration_s: 43200, summary: { per_space: { [corr]: { mean_occupancy: s.present, peak_occupancy: 1 } }, metrics: r.metrics }, population: { arrived: s.arrived } })) as unknown as RunRecord[];
  return buildModel(plan, CFG, st, runs, records);
}

let planA: Plan, planB: Plan, stA: DesignStatic, stB: DesignStatic, A: DesignModel, B: DesignModel;
beforeAll(() => {
  // Slot A here = open-plan benching (the owner's B), slot B = private offices (the owner's A): the hand-built numbers
  // below were tuned to each plan in its slot. The app's default order is the reverse (scenes.ts).
  planA = fixture('arch540-b-open-benching'); planB = fixture('arch540-a-private-offices');
  stA = designStatic(planA, CFG); stB = designStatic(planB, CFG);
  const cafe = (p: Plan) => p.rooms.find((r) => r.tag === 'cafe-kitchen')!.id;
  A = model(planA, stA, { arrived: 270, cafePeak: 28.4, officePeak: 2, held: { [cafe(planA)]: 5800, 'L02-reception': 100 }, nonwcPh: 0.043, present: 150 });
  B = model(planB, stB, { arrived: 92, cafePeak: 15.6, officePeak: 2, held: { [cafe(planB)]: 1030 }, nonwcPh: 0.023, present: 50 });
}, 240_000);

describe('item 2: materiality band', () => {
  it('band.one_second_or_five_percent', () => {
    expect(material(0.7, 17, 'seconds')).toBe(false); // +0.7 s: under 1 s
    expect(material(-1.4, 15.6, 'seconds')).toBe(true); // −1.4 s, −9 %
    expect(material(1.2, 40, 'seconds')).toBe(false); // 3 %: under 5 %
    expect(material(0.015, 0.24, 'share')).toBe(false); // 1.5 percentage points
    expect(material(0.03, 0.24, 'share')).toBe(true);
    expect(material(0.04, 1, 'other')).toBe(false);
    expect(THRESHOLDS.same_abs_s.value).toBe(1); expect(THRESHOLDS.same_rel.value).toBe(0.05);
  });
  it('band.clear_but_immaterial_reads_same', () => {
    const def = metricDefs([]).find((d) => d.key === 'queue_wait_mean_s')!;
    const d = { mean: -0.5, ci: 0.1, rel: -0.03, clear: true, verdict: 'clear difference' as const, material: false };
    expect(rowVerdict({ def, better: null, d })).toBe('same');
    expect(sameMark({ d })).toBe('≈ same');
  });
});

describe('item 8: egress to an exit-stair door', () => {
  it('egress.within_the_limit_removes_the_core_lever', () => {
    const eg = egressOf(A)!;
    expect(eg.limit).toBe(45); expect(eg.limit40).toBe(40);
    expect(eg.rows.length).toBe(stA.core.rows.length);
    expect(eg.over.length).toBe(0); // ARCH540 B (open-plan benching): the farthest desk is ~32 m from an exit-stair door
    const fs = findings(A);
    expect(fs.some((f) => f.id === 'egress-over')).toBe(false);
    for (const f of fs.filter((x) => x.q === 1 && (x.id.startsWith('core-far') || x.id.startsWith('core-cross')))) expect(f.noLever).toMatch(/No code-based lever/);
    const ans = answerOf(A, 1, fs)!;
    expect(ans.found).toMatch(/m from an exit-stair door/);
    expect(ans.change).toMatch(/^No change needed/);
  });
  it('egress.over_the_limit_rings_and_carries_the_lever', () => {
    // Push 3 desks to 50 m (synthetic): the finding fires, with the add-a-stair lever and the rings.
    const st: DesignStatic = { ...stA, core: { ...stA.core, rows: stA.core.rows.map((r, i) => (i < 3 ? { ...r, exit: { ...r.exit!, m: 50 } } : r)) } };
    const m = { ...A, static: st };
    const f = findings(m).find((x) => x.id === 'egress-over')!;
    expect(f.lever).toMatch(/exit stair or move the core/);
    expect(f.noLever).toBeUndefined();
    expect(f.ring!.length).toBe(3);
    expect(answerOf(m, 1, findings(m))!.finding).toBe('egress-over');
    const ctx = new Proxy({}, { get: () => () => {}, set: () => true }) as unknown as CanvasRenderingContext2D;
    expect(ringEgress(ctx, { scale: 10, x0: 0, y0: 0, ox: 0, oy: 0 } as never, st.core.rows)).toBe(3);
  });
});

describe('item 3: held in a crowd', () => {
  it('held.zone_finding_per_person_and_q2_answer', () => {
    expect(A.held![0].name).toMatch(/Coffee Bar/);
    expect(A.held![0].perPerson.mean).toBeCloseTo(5800 / 270, 6);
    const fs = findings(A), f = fs.find((x) => x.id === `held-${A.held![0].room}`)!;
    expect(f.q).toBe(2); expect(f.lever).toMatch(/walkway/);
    expect(answerOf(A, 2, fs)!.finding).toBe(f.id); // bigger than any queueing element: it leads Q2
    expect(A.metrics.held_worst_ps.mean).toBeCloseTo(5800, 6);
    expect(A.metrics.held_cafe_ps.mean).toBeCloseTo(5800, 6); // the café row: the same room kind on both sides
    // A model without held records (an older cache) drops the rows instead of reading 0.
    const old = buildModel(planA, CFG, stA, A.runs.map((r) => ({ ...r, held: undefined })), A.records);
    expect(old.held).toBeUndefined(); expect(old.metrics.held_worst_ps).toBeUndefined();
  });
});

describe('items 4–5: café peak ÷ seats, one-place rooms, the plain summary', () => {
  it('cafe.peak_per_seat_and_one_place_note', () => {
    expect(A.cafe!.seats).toBe(20);
    expect(A.metrics.cafe_peak_per_seat.mean).toBeCloseTo(28.4 / 20, 6);
    const fs = findings(A);
    const one = fs.filter((f) => f.id === 'crowd-one-place');
    expect(one.length).toBe(1);
    expect(one[0].artefact).toBe('not crowding');
    expect(one[0].text).toMatch(/visitor/);
    expect(fs.some((f) => /^crowd-L02-office/.test(f.id))).toBe(false); // never "over capacity" one by one
    expect(fs.find((f) => f.id === `crowd-${A.cafe!.room}`)!.text).toMatch(/20 seats/);
  });
  it('scorecard.summary_three_plain_lines_and_named_cafe', () => {
    const rows = scorecardRows(A, B);
    const cafe = rows.find((x) => x.key === 'cafe_peak_per_seat')!;
    expect(cafe.label).toMatch(/A: Coffee Bar, 20 seats · B: Coffee Bar, 26 seats/);
    expect(rowVerdict(cafe)).toBe('better');
    const lines = summaryLines(rows);
    expect(lines.length).toBeGreaterThan(0); expect(lines.length).toBeLessThanOrEqual(3);
    const picks = summaryPicks(rows);
    expect(new Set(picks.map((x) => x.def.key.replace(/_(mean|p90)_s$/, ''))).size).toBe(picks.length); // one line per metric family
    expect(picks.some((x) => x.def.key === 'cafe_peak_per_seat')).toBe(true); // 142 % vs 60 % leads
    expect(picks.every((x) => x.d.material !== false)).toBe(true);
    for (const l of lines) expect(l).toMatch(/B (better|worse) — B .* vs A /);
  });
});

describe('items 1 and 6: Q4 headline, verdict basis, co-presence chip', () => {
  it('q4.verdict_on_one_basis_only', () => {
    const rows = scorecardRows(A, B), v = (k: string) => rowVerdict(rows.find((x) => x.key === k)!);
    expect(Q4_VERDICT_BASIS).toBe('density');
    expect(v('encounters_nonwc_per_ph')).toBe('descriptive');
    expect(['better', 'worse', 'same']).toContain(v('encounters_nonwc_density'));
    expect(rows.find((x) => x.key === 'encounters_nonwc_density')!.chip).toBe(Q4_INTERIM);
    for (const k of ['encounters_per_ph', 'copresence_episodes_per_ph', 'copresence_share']) expect(v(k)).toBe('descriptive');
    expect(rows.find((x) => x.key === 'copresence_share')!.chip).toBe(CHIP_PITCH);
    // Density-adjusted = rate ÷ (people present per 100 m²).
    const dens = (100 * 150) / A.people.nia_m2;
    expect(A.metrics.encounters_nonwc_density.mean).toBeCloseTo(A.metrics.encounters_nonwc_per_ph.mean / dens, 6);
  });
  it('q4.answer_leads_with_outside_wc_rate_and_copresence_has_no_verdict', () => {
    const fs = findings(A);
    expect(fs.some((f) => f.id === 'copresence-low')).toBe(false); // the 30 % benchmark is not applied
    const pc = answerOf(A, 4, fs, '', 'pc')!;
    expect(pc.found).toMatch(/planned \+ chance encounters outside the WCs/);
    expect(pc.change).toMatch(/A\/B/);
    const co = answerOf(A, 4, fs, '', 'co')!;
    expect(co.found).toContain(CHIP_PITCH);
    expect(co.change).toMatch(/^No verdict/);
  });
});

describe('item 7: ARCH540 arrivals by lift only', () => {
  it('fixtures.lift_entrances_only_and_stairs_stay_exits', () => {
    for (const name of ['arch540-b-open-benching', 'arch540-a-private-offices']) {
      const j = raw(name), p = fixture(name);
      expect(j.entrances.length).toBe(6);
      expect(j.entrances.every((e: { kind: string; vertical_link: string }) => e.kind === 'elevator' && /^el-[ab]\d$/.test(e.vertical_link))).toBe(true);
      expect(Math.abs(j.entrances.reduce((s: number, e: { arrival_share: number }) => s + e.arrival_share, 0) - 1)).toBeLessThan(1e-9);
      expect(p.entrances.some((e) => e.auto_generated)).toBe(false);
      expect(p.vertical_links.filter((v) => v.type === 'stair' && v.exit).length).toBe(4);
    }
  });
});
