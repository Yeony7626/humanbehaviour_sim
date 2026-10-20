// Coding-agent tests, not a gate file: confidence labels (owner decision 2026-10-20) — every metric and every finding kind
// has a class in the ONE table, the classes agree with their drivers' source marks, and the room-specific rules (café →
// lunch location assumption; WC / reception held time → artefact) and the Answer / scorecard labels.
// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { centroid, designStatic, loadPlan, resolveConfig, type DesignRun, type DesignStatic, type Plan, type RunRecord } from '@behavior-sim/sim-core';
import { buildModel, metricDefs, type DesignModel } from '../src/app/design/model';
import { answerOf, findings } from '../src/app/design/findings';
import { answerConfidence, CONFIDENCE_TABLE, classOfDrivers, DRIVERS, FINDING_KINDS, findingConfidence, metricConfidence, rowConfidence } from '../src/app/design/confidence';
import { chipText } from '../src/app/ConfidenceChip';
import { scorecardRows } from '../src/ab/scorecard';

const HERE = import.meta.url;
const fixture = (name: string) => loadPlan(JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${name}.json`, HERE), 'utf8'))) as Plan;
const CFG = resolveConfig({ preset: 'office', run: { seed: 1, walk_cell_m: 0.25, duration_s: 12 * 3600 }, occupancy: { k_meas: { default: 1, peak: 1 } } });
const TAGS = ['lobby', 'reception', 'open-plan', 'cellular', 'meeting', 'cafe-kitchen', 'print-aux', 'wc', 'corridor', 'stair', 'elevator-lobby', 'parcel-room', 'amenity', 'unit', 'retail', 'parkade-lobby', 'loading', 'other'];

let plan: Plan, st: DesignStatic, M: DesignModel;
const room = (tag: string) => plan.rooms.find((r) => r.tag === tag)!;
/** A hand-built 5-seed model on office-floor that triggers most finding kinds: held time in the café, the WC and at
 *  reception; a crowded café and meeting room; a queue at a door and at the reception service point; a high lift wait;
 *  utilisation over 100 %; encounters. */
function model(scale = 1): DesignModel {
  const cafe = room('cafe-kitchen'), wc = room('wc'), rec = room('reception'), meet = room('meeting'), corr = plan.rooms.find((r) => r.is_circulation)!;
  const door = plan.doors[0], sp = plan.service_points[0];
  const runs: DesignRun[] = [1, 2, 3, 4, 5].map((seed, i) => {
    const f = scale * (1 + 0.02 * (i - 2)), zero = { planned: 0, chance: 0, copresence: 0 };
    const at = (r: Plan['rooms'][number]) => ({ level: r.level, point: centroid(r.polygon) });
    const cell = (r: Plan['rooms'][number], chance: number) => ({ level: r.level, cell: 0, x: centroid(r.polygon)[0], y: centroid(r.polygon)[1], room: r.id, category: 'circulation', planned: 0, chance, copresence: 1 });
    return {
      seed, arrived_distinct: 20,
      delays: [
        { id: door.id, kind: 'door', label: 'door', at: [at(corr)], width_m: 0.9, waits: 30, delay_ps: 400 * f, mean_s: 5, p95_s: 9, max_queue: 4, max_queue_t: 3600 },
        ...(sp ? [{ id: sp.id, kind: 'service' as const, label: 'service', at: [at(rec)], waits: 10, delay_ps: 300 * f, mean_s: 5, p95_s: 9, max_queue: 3, max_queue_t: 4000 }] : []),
      ],
      vertical: { lift_trips: 10, stair_trips: 10, stair_share: 0.5, lift_wait: { n: 10, mean: 40 * f, p90: 50, max: 60, p95: 55 } },
      encounters: { cells: [cell(corr, 20 * f), cell(wc, 50 * f)] as never, totals: { planned: 0, chance: 70 * f, copresence: 2 }, by_category: { circulation: { ...zero, chance: 20 * f }, workspace: zero, amenity: { ...zero, chance: 50 * f }, meeting: zero, other: zero }, person_hours: 200 },
      crowding: plan.rooms.map((r) => { const peak = r.id === cafe.id ? 3 * Math.max(1, r.capacity) * f : r.id === meet.id ? 3 * Math.max(1, r.capacity) * f : 0; return { room: r.id, tag: r.tag, level: r.level, peak, capacity: r.capacity, ratio: r.capacity ? peak / r.capacity : NaN, time_of_use_s: 0 }; }),
      metrics: { copresence_share: 0.2 * f, utilisation_average: 1.2, utilisation_peak_hour: 1.3 },
      held: { total_s: 900 * f, rooms: [{ room: cafe.id, level: cafe.level, s: 500 * f }, { room: wc.id, level: wc.level, s: 300 * f }, { room: rec.id, level: rec.level, s: 100 * f }], people: 10, bins: [], bin_s: 900 },
    } as DesignRun;
  });
  const records = runs.map((r) => ({ seed: r.seed, duration_s: 43200, summary: { per_space: { [corr.id]: { mean_occupancy: 15, peak_occupancy: 20 } }, metrics: r.metrics }, population: { arrived: 20 } })) as unknown as RunRecord[];
  return buildModel(plan, CFG, st, runs, records);
}

beforeAll(() => { plan = fixture('office-floor'); st = designStatic(plan, CFG); M = model(); }, 120_000);

describe('one table: every metric and finding kind has a class', () => {
  it('confidence.every_metric_key_has_a_class', () => {
    for (const d of metricDefs(TAGS)) {
      const c = metricConfidence(d.key, { def: d, config: CFG });
      expect(c, d.key).toBeDefined();
      expect(['geometry', 'sourced', 'assumption', 'artefact']).toContain(c!.cls);
      // Per-person companions share the class of their metric.
      expect(metricConfidence(`${d.key}__per_arrived_person`)?.cls, d.key).toBe(metricConfidence(d.key)?.cls);
    }
  });
  it('confidence.every_finding_kind_in_findings_ts_has_a_class', () => {
    // Every id literal / template prefix findings.ts can emit.
    const src = readFileSync(new URL('../src/app/design/findings.ts', HERE), 'utf8');
    const ids = [...src.matchAll(/\bid: (?:'([a-z0-9-]+)'|`([a-z0-9-]+)\$\{)/g)].map((m) => m[1] ?? m[2]);
    expect(ids.length).toBeGreaterThanOrEqual(12);
    for (const id of ids) expect(FINDING_KINDS.some((p) => id === p || id.startsWith(p) || p.startsWith(id)), id).toBe(true);
    for (const f of findings(M)) expect(FINDING_KINDS.some((p) => f.id === p || f.id.startsWith(p)), f.id).toBe(true);
  });
  it('confidence.table_classes_agree_with_driver_sources', () => {
    const entries = [...Object.entries(CONFIDENCE_TABLE.metrics), ...CONFIDENCE_TABLE.findings];
    for (const [k, e] of entries) {
      for (const d of e.drivers) expect(DRIVERS[d], `${k}: ${d}`).toBeDefined();
      if (e.cls === 'artefact') expect(e.artefact, k).toBeDefined();
      else expect(classOfDrivers(e.drivers), k).toBe(e.cls);
    }
  });
});

describe('labels on findings, Answers and scorecard rows', () => {
  it('confidence.findings_by_room_and_artefacts', () => {
    const fs = findings(M), by = (id: string) => fs.find((f) => f.id === id);
    // Café held time and café crowding rest on the lunch location shares (A).
    const hc = by(`held-${room('cafe-kitchen').id}`)!, c = findingConfidence(hc, M);
    expect(c.cls).toBe('assumption');
    expect(c.assumptions.join(' ')).toMatch(/where lunch is eaten/);
    expect(chipText(c)).toMatch(/^assumption-driven · where lunch is eaten/);
    // Held time in the WC and at reception: artefacts, model notes (not design findings), never the Q2 Answer.
    for (const tag of ['wc', 'reception']) {
      const f = by(`held-${room(tag).id}`)!;
      expect(findingConfidence(f, M).cls, tag).toBe('artefact');
      expect(f.artefact, tag).toMatch(/^artefact/);
    }
    expect(answerOf(M, 2, fs)?.finding ?? '').not.toMatch(new RegExp(`held-(${room('wc').id}|${room('reception').id})$`));
    // Every card flagged as a model note classes as an artefact, except the lift-wait note (the brief lists the lift
    // model as sourced behaviour; the card stays a model note).
    for (const f of fs.filter((x) => x.artefact && x.id !== 'lift-wait')) expect(findingConfidence(f, M).cls, f.id).toBe('artefact');
    expect(findingConfidence(by('lift-wait')!, M).cls).toBe('sourced');
    // Meeting room crowding: the meeting rule (S16), sourced.
    const fm = by(`crowd-${room('meeting').id}`);
    if (fm) expect(findingConfidence(fm, M).cls).toBe('sourced');
    // Geometry findings stay geometry; queues sourced; the reception service queue rests on the assumed 90 s check-in.
    for (const f of fs.filter((x) => /^(core-|amenity-|egress)/.test(x.id))) expect(findingConfidence(f, M).cls, f.id).toBe('geometry');
    expect(findingConfidence(by(`pinch-${plan.doors[0].id}`)!, M).cls).toBe('sourced');
    if (plan.service_points[0]) expect(findingConfidence(by(`pinch-${plan.service_points[0].id}`)!, M).assumptions.join(' ')).toMatch(/reception check-in/);
    // Every tooltip names its drivers and their sources.
    for (const f of fs) expect(findingConfidence(f, M).tip, f.id).toMatch(/Driven by:\n• .+ — .+/);
  });
  it('confidence.hot_desk_makes_run_numbers_assumption_driven', () => {
    const hot = { ...M, config: resolveConfig({ ...CFG, occupancy: { ...CFG.occupancy, desk_policy: 'hot-desk' } }) };
    expect(metricConfidence('queue_delay_total_ps', { config: hot.config })?.cls).toBe('assumption');
    expect(metricConfidence('core_walk_mean_s', { config: hot.config })?.cls).toBe('geometry');
    expect(findingConfidence(findings(M).find((f) => f.id.startsWith('pinch-'))!, hot).assumptions.join(' ')).toMatch(/hot-desk/);
  });
  it('confidence.answers_and_scorecard_rows', () => {
    const fs = findings(M);
    for (const q of [1, 2, 3, 4] as const) {
      const c = answerConfidence(M, q, answerOf(M, q, fs), fs);
      expect(c, `Q${q}`).not.toBeNull();
    }
    expect(answerConfidence(M, 1, answerOf(M, 1, fs), fs)!.cls).toBe('geometry');
    expect(answerConfidence(M, 4, answerOf(M, 4, fs), fs)!.cls).toBe('assumption');
    const rows = scorecardRows(M, model(1.3));
    for (const r of rows) expect(rowConfidence(r, M, M), r.key).toBeDefined();
    expect(rowConfidence(rows.find((r) => r.key === 'encounters_per_ph')!, M, M)!.cls).toBe('artefact');
    expect(rowConfidence(rows.find((r) => r.key === 'core_walk_mean_s')!, M, M)!.cls).toBe('geometry');
    // A share row that the 2 pp band alone calls "≈ same" names the band as its assumption.
    const share = { key: 'core_cross_share', def: { kind: 'geometry' as const, unit: '%' }, d: { clear: true, material: false } };
    expect(rowConfidence(share)!.assumptions.join(' ')).toMatch(/2 percentage points/);
  });
});
