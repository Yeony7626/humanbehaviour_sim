// Design model of one plan option over N seeds: the seed-independent geometry metrics (exact) plus every per-seed metric
// reduced to mean ± CI. One registry of metrics serves the question panels, the findings, the A/B scorecard and the CSV.
import { TAG_DEFAULTS, type DesignRun, type DesignStatic, type ElementDelay, type Plan, type Pt, type RunConfig, type RunRecord } from '@behavior-sim/sim-core';
import { exactStat, statOf, type Stat } from './stats';
import { Q4_INTERIM, Q4_VERDICT_BASIS, THRESHOLDS } from './thresholds';
import { carName, displayName, roomName, verticalName } from '../names';

/** WC rooms (R3-FIX7): masked on the encounter maps by default, a model artefact (no stall targets). */
export const isWc = (tag: string) => tag === 'wc';

/** Seat or desk rooms: where peak ÷ capacity is a use measure (A, thresholds.ts `capacity`). */
export const seatedTag = (tag: string) => { const t = TAG_DEFAULTS[tag as keyof typeof TAG_DEFAULTS]?.target; return t === 'seat' || t === 'desk'; };

export type Question = 1 | 2 | 3 | 4;
export const QUESTIONS: Record<Question, { title: string; ask: string; lever: string }> = {
  1: { title: 'Core & vertical placement', ask: 'How far is every desk from a stair or lift, and how long do people wait?', lever: 'move the core, change plate depth or shape, add a second stair' },
  2: { title: 'Circulation sizing', ask: 'Where do people lose time queueing, and how much?', lever: 'widen the door, corridor or stair, reroute, add an opening' },
  3: { title: 'Amenity & programme placement', ask: 'How far is each amenity from the desks, and is it crowded?', lever: 'relocate, resize, duplicate or re-mix programme' },
  4: { title: 'Collaboration potential', ask: 'Where do people meet by chance or work side by side?', lever: 'shape shared spaces, overlap circulation with amenities' },
};

export interface MetricDef {
  key: string; q: Question; label: string; unit: string;
  /** Display multiplier (100 for shares shown in %). */
  scale?: number; digits?: number;
  /** 'geometry' = from the plan's routes, no seed variance; 'run' = per seed, mean ± CI. */
  kind: 'geometry' | 'run';
  better?: 'lower' | 'higher';
  window: string;
  /** A total that scales with headcount: the scorecard adds a per-person row (people who arrived, R3-FIX3) next to it. */
  total?: boolean;
  /** Informational row: shown, never a finding, a verdict or part of the ranking (R3-FIX7). */
  info?: boolean;
  /** Only meaningful with more than one level modelled (shown as n/a on a single-level plan). */
  multiLevel?: boolean;
  /** A short chip after the label (owner decisions 2026-10-20): why a row is descriptive, or that its verdict is interim. */
  chip?: string;
}

/** Chips (owner decisions 2026-10-20). */
export const CHIP_PITCH = 'depends on desk pitch vs the 1.5 m radius';
export const CHIP_DENSITY = 'scales with density: descriptive';
export const CHIP_WC = 'descriptive · includes WC artefact';
const DENSITY_UNIT = 'per person-hour ÷ people per 100 m²';

/** Units in plain words (R5-FIX9): never "p·s" or "/person·h" on first read. */
export const PS_DAY = 'person-seconds lost a day';
export const PER_PH = 'per person per hour';
/** "How computed" of the per-person-hour rows (R5-FIX9: the formula moved out of the row label). */
export const PER_PERSON_HOUR_HOW = (hours: number) => `Encounters per person per hour = encounters ÷ person-hours; person-hours = mean people present × ${hours} h.`;

const AMENITY_LABEL: Record<string, string> = { 'cafe-kitchen': 'café / kitchen', wc: 'WC', meeting: 'meeting room', 'print-aux': 'print / copy', amenity: 'amenity room', 'parcel-room': 'parcel room', cellular: 'private office', 'open-plan': 'open plan', reception: 'reception' };
export const amenityLabel = (tag: string) => AMENITY_LABEL[tag] ?? tag;

/** The metric registry for a plan option (amenity rows depend on which amenity tags the plan has). */
export function metricDefs(tags: readonly string[]): MetricDef[] {
  const G = 'plan geometry, free walking speed', D = 'whole run';
  return [
    { key: 'core_walk_mean_s', q: 1, label: 'Walk to nearest core (mean)', unit: 's', kind: 'geometry', better: 'lower', window: G },
    { key: 'core_walk_p90_s', q: 1, label: 'Walk to nearest core (busiest 10 % of desks)', unit: 's', kind: 'geometry', better: 'lower', window: G },
    { key: 'core_cross_share', q: 1, label: 'Desks whose core route crosses the plate', unit: '%', scale: 100, digits: 0, kind: 'geometry', better: 'lower', window: G },
    // Egress (owner decision 2026-10-20, item 8): route length to the nearest exit (exit-stair door or street exit) vs NBC / VBBL 3.4.2.5; the
    // verdict sits on the sprinklered limit (sprinklered assumed, A).
    { key: 'egress_max_m', q: 1, label: 'Farthest desk to an exit (exit-stair door or street exit)', unit: 'm', digits: 1, kind: 'geometry', better: 'lower', window: G },
    { key: 'egress_mean_m', q: 1, label: 'Desk to the nearest exit, mean (exit-stair door or street exit)', unit: 'm', digits: 1, kind: 'geometry', better: 'lower', window: G },
    { key: 'egress_over_sprinklered', q: 1, label: `Desks over ${THRESHOLDS.egress_travel_m_sprinklered.value} m from an exit (exit-stair door or street exit; sprinklered limit, sprinklered assumed)`, unit: 'desks', digits: 0, kind: 'geometry', better: 'lower', window: G },
    { key: 'egress_over_unsprinklered', q: 1, label: `Desks over ${THRESHOLDS.egress_travel_m.value} m from an exit (exit-stair door or street exit; unsprinklered limit)`, unit: 'desks', digits: 0, kind: 'geometry', window: G, info: true },
    { key: 'lift_wait_mean_s', q: 1, label: 'Lift wait (mean)', unit: 's', kind: 'run', better: 'lower', window: D },
    { key: 'lift_wait_p95_s', q: 1, label: 'Lift wait (busiest 5 %)', unit: 's', kind: 'run', better: 'lower', window: D },
    { key: 'stair_share', q: 1, label: 'Vertical trips by stair', unit: '%', scale: 100, digits: 0, kind: 'run', window: D },
    { key: 'vertical_trips', q: 1, label: 'Vertical trips', unit: 'per day', digits: 0, kind: 'run', window: D, total: true, multiLevel: true },
    { key: 'queue_delay_total_ps', q: 2, label: 'Time lost queueing, all elements', unit: PS_DAY, kind: 'run', better: 'lower', window: D, total: true },
    // The worst element (R5-FIX1): the element with the highest N-seed mean, a lift bank counted as one (worstElement).
    { key: 'queue_delay_worst_ps', q: 2, label: 'Time lost at the worst element', unit: PS_DAY, kind: 'run', better: 'lower', window: D, total: true },
    // Held in a crowd (owner decision 2026-10-20, item 3): stopped by a full density cell, not a formal queue. The worst
    // zone is the room with the highest N-seed mean (heldZones), named in the scorecard label.
    { key: 'held_total_ps', q: 2, label: 'Time held in a crowd, all zones', unit: PS_DAY, kind: 'run', better: 'lower', window: D, total: true },
    { key: 'held_worst_ps', q: 2, label: 'Time held in a crowd, worst zone', unit: PS_DAY, kind: 'run', better: 'lower', window: D, total: true },
    // The café through-route (item 3, "Coffee Bar 21.6 vs 11.2 s per person"): the same room kind on both sides.
    { key: 'held_cafe_ps', q: 2, label: 'Time held in a crowd in the café / kitchen', unit: PS_DAY, kind: 'run', better: 'lower', window: D, total: true },
    { key: 'queue_max', q: 2, label: 'Longest queue anywhere', unit: 'people', digits: 1, kind: 'run', better: 'lower', window: D },
    { key: 'queue_wait_mean_s', q: 2, label: 'Queue wait (mean of waits)', unit: 's', kind: 'run', better: 'lower', window: D },
    { key: 'queue_wait_p95_s', q: 2, label: 'Queue wait (busiest 5 %)', unit: 's', kind: 'run', better: 'lower', window: D },
    ...tags.flatMap((t): MetricDef[] => [
      { key: `amenity_${t}_mean_s`, q: 3, label: `Walk to ${amenityLabel(t)} (mean)`, unit: 's', kind: 'geometry', better: 'lower', window: G },
      { key: `amenity_${t}_p90_s`, q: 3, label: `Walk to ${amenityLabel(t)} (busiest 10 % of desks)`, unit: 's', kind: 'geometry', better: 'lower', window: G },
    ]),
    // Owner decision 2026-10-20, item 4: café / kitchen peak occupancy ÷ its seat targets (the busiest café, named).
    { key: 'cafe_peak_per_seat', q: 3, label: 'Café peak ÷ seats', unit: '%', scale: 100, digits: 0, kind: 'run', better: 'lower', window: D },
    { key: 'utilisation_average', q: 3, label: 'Desk utilisation (average)', unit: '%', scale: 100, digits: 0, kind: 'run', window: D },
    { key: 'utilisation_peak_hour', q: 3, label: 'Desk utilisation (peak hour)', unit: '%', scale: 100, digits: 0, kind: 'run', window: 'busiest clock hour' },
    // Rooms of two or more places only (owner decision 2026-10-20, item 5: a 1-desk office with a visitor is not crowding).
    { key: 'rooms_over_capacity', q: 3, label: 'Seated rooms over capacity at peak (rooms of 2+ places)', unit: 'rooms', digits: 1, kind: 'run', better: 'lower', window: D },
    // Q4 (owner decisions 2026-10-20, items 1 and 6): the headline is planned + chance encounters OUTSIDE the WCs per person
    // per hour; the verdict sits on ONE of its two forms (Q4_VERDICT_BASIS, interim, owner to confirm), the other is
    // descriptive. Every other encounter row is descriptive; co-presence carries the desk-pitch chip and no verdict.
    // "People sitting near a teammate per 100 m²" and the 30 % benchmark are dropped until validated.
    { key: 'encounters_nonwc_per_ph', q: 4, label: 'Planned + chance encounters outside WCs, per person per hour', unit: PER_PH, digits: 3, kind: 'run', window: D,
      ...(Q4_VERDICT_BASIS === 'raw' ? { better: 'higher' as const, chip: Q4_INTERIM } : { info: true, chip: CHIP_DENSITY }) },
    { key: 'encounters_nonwc_density', q: 4, label: 'Planned + chance encounters outside WCs, density-adjusted', unit: DENSITY_UNIT, digits: 3, kind: 'run', window: D,
      ...(Q4_VERDICT_BASIS === 'density' ? { better: 'higher' as const, chip: Q4_INTERIM } : { info: true }) },
    { key: 'encounters_per_ph', q: 4, label: 'Encounters per person per hour, WCs included', unit: PER_PH, digits: 2, kind: 'run', window: D, info: true, chip: CHIP_WC },
    { key: 'chance_encounters_per_person_hour', q: 4, label: 'Chance encounters per person per hour, WCs included', unit: PER_PH, digits: 3, kind: 'run', window: D, info: true, chip: CHIP_DENSITY },
    { key: 'copresence_share', q: 4, label: 'Share sitting near a teammate', unit: '%', scale: 100, digits: 1, kind: 'run', window: 'snapshot rounds', info: true, chip: CHIP_PITCH },
    { key: 'copresence_episodes_per_ph', q: 4, label: 'Sitting-near episodes per person per hour', unit: PER_PH, digits: 2, kind: 'run', window: D, info: true, chip: CHIP_PITCH },
    { key: 'encounters_circulation_share', q: 4, label: 'Encounters in circulation', unit: '%', scale: 100, digits: 0, kind: 'run', window: D },
  ];
}

/** Geometry numbers (no seed). */
export function staticScalars(st: DesignStatic): Record<string, number> {
  const rows = st.core.rows.filter((r) => r.core);
  const s = rows.map((r) => r.core!.s).sort((a, b) => a - b);
  const out: Record<string, number> = {};
  if (s.length) {
    out.core_walk_mean_s = s.reduce((a, b) => a + b, 0) / s.length;
    out.core_walk_p90_s = s[Math.max(0, Math.ceil(0.9 * s.length) - 1)];
    out.core_cross_share = rows.filter((r) => r.crosses_plate).length / rows.length;
  }
  for (const a of st.amenity) { out[`amenity_${a.tag}_mean_s`] = a.s.mean; out[`amenity_${a.tag}_p90_s`] = a.s.p90; }
  const ex = st.core.rows.filter((r) => r.exit).map((r) => r.exit!.m);
  if (ex.length) {
    out.egress_max_m = Math.max(...ex); out.egress_mean_m = ex.reduce((a, b) => a + b, 0) / ex.length;
    out.egress_over_sprinklered = ex.filter((x) => x > THRESHOLDS.egress_travel_m_sprinklered.value).length;
    out.egress_over_unsprinklered = ex.filter((x) => x > THRESHOLDS.egress_travel_m.value).length;
  }
  return out;
}

/** Numbers of one seed. */
export function runScalars(r: DesignRun, plan: Plan): Record<string, number> {
  const m = r.metrics, e = r.encounters, out: Record<string, number> = {};
  out.lift_wait_mean_s = r.vertical.lift_wait.mean; out.lift_wait_p95_s = r.vertical.lift_wait.p95;
  out.stair_share = r.vertical.stair_share; out.vertical_trips = r.vertical.lift_trips + r.vertical.stair_trips;
  out.queue_delay_total_ps = r.delays.reduce((s, d) => s + d.delay_ps, 0);
  // The worst element of each run (varies by seed): evidence drawer only (R5-FIX1); the registry row uses worstElement.
  out.queue_delay_worst_run_ps = r.delays.length ? Math.max(...r.delays.map((d) => d.delay_ps)) : 0;
  out.queue_max = r.delays.length ? Math.max(...r.delays.map((d) => d.max_queue)) : 0;
  for (const k of ['queue_wait_mean_s', 'queue_wait_p95_s', 'utilisation_average', 'utilisation_peak_hour', 'chance_encounters_per_person_hour', 'copresence_share']) if (k in m) out[k] = m[k];
  const circ = new Map(plan.rooms.map((x) => [x.id, x.is_circulation]));
  out.rooms_over_capacity = r.crowding.filter((c) => !circ.get(c.room) && seatedTag(c.tag) && c.capacity > 1 && c.ratio > 1).length;
  if (e.person_hours > 0) { out.encounters_per_ph = (e.totals.planned + e.totals.chance) / e.person_hours; out.copresence_episodes_per_ph = e.totals.copresence / e.person_hours; }
  if (r.held) out.held_total_ps = r.held.total_s;
  // Outside WCs (R3-FIX7, display only): the WC fallback point (no stall targets) gathers encounters as a model artefact.
  if (e.person_hours > 0) {
    const wc = new Set(plan.rooms.filter((x) => isWc(x.tag)).map((x) => x.id));
    const inWc = e.cells.reduce((s, c) => s + (c.room && wc.has(c.room) ? c.planned + c.chance : 0), 0);
    out.encounters_nonwc_per_ph = (e.totals.planned + e.totals.chance - inWc) / e.person_hours;
  }
  const located = e.cells.reduce((s, c) => s + c.planned + c.chance + c.copresence, 0);
  if (located) out.encounters_circulation_share = (e.by_category.circulation.planned + e.by_category.circulation.chance + e.by_category.circulation.copresence) / located;
  return out;
}

/** Plain-language element name (R2F10d; R5-FIX2 never a raw id): a door is named by the room it serves ("Women's WC
 *  door"), a stair by its stair room ("ST-4 · Stair"), a lift car "lift A1", a service point by its room. */
export function elementName(plan: Plan, d: { id: string; kind: string; label: string }): string {
  if (d.kind === 'door') {
    const door = plan.doors.find((x) => x.id === d.id);
    if (!door) return d.label;
    const [a, b] = door.rooms.map((id) => plan.rooms.find((r) => r.id === id));
    const named = b && !b.is_circulation ? b : a && !a.is_circulation ? a : b ?? a;
    return named ? `${displayName(named)} door` : d.label;
  }
  if (d.kind === 'service') {
    const sp = plan.service_points.find((x) => x.id === d.id), t = sp && plan.targets.find((x) => x.id === sp.target);
    return t ? `${roomName(plan, t.room)} service point` : d.label;
  }
  if (d.kind === 'lift') return carName(plan, d.id);
  if (d.kind === 'stair') return verticalName(plan, d.id);
  return d.label;
}

/** Lift cars / elements closer than this to another member belong to one group (single linkage) [m] (A: a lift bank;
 *  ARCH540: car pitch 2.3–2.8 m, the service car 6.3 m from the bank stays apart). */
export const GROUP_M = 5;
/** Single-linkage groups of items whose points lie within `d` of some other member; input order kept within groups. */
export function linkGroups<T>(items: readonly T[], pt: (x: T) => readonly [number, number], d = GROUP_M): T[][] {
  const parent = items.map((_, i) => i), find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < items.length; i++) for (let j = 0; j < i; j++) {
    const a = pt(items[i]), b = pt(items[j]);
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= d) parent[find(i)] = find(j);
  }
  const out = new Map<number, T[]>();
  items.forEach((x, i) => { const r = find(i); (out.get(r) ?? out.set(r, []).get(r)!).push(x); });
  return [...out.values()];
}
export const shortId = (id: string) => id.replace(/:[^:]*$/, '');
/** 'el-a1', 'el-a2', 'el-b3' → 'A–B'; '' when the ids do not follow the letter + number pattern. */
export function bankName(ids: string[]): string {
  const ls = [...new Set(ids.map((id) => /^[a-z]+-([a-z]+)\d+$/i.exec(shortId(id))?.[1]?.toUpperCase() ?? ''))].sort();
  return ls.every(Boolean) ? (ls.length > 1 ? `${ls[0]}–${ls[ls.length - 1]}` : ls[0]) : '';
}

/**
 * One element of the plan as the design review counts it (P6 visual review round 5, R5-FIX1): a door, a stair, a service
 * point, or a lift bank — the lift cars of one level within GROUP_M of each other — counted as ONE element with the time
 * lost summed over its cars per seed. `id` is the element id, or "bank:" + the car ids for a bank of two or more cars.
 */
export interface DesignElement {
  id: string; kind: ElementDelay['kind']; name: string; level: string; point: Pt;
  /** Time lost queueing per seed (person-seconds), summed over the cars of a bank; and its mean ± CI. */
  perSeed: number[]; delay: Stat;
  /** The cars of a bank (one entry for any other element), largest delay first. */
  members: AggElement[];
  worst_queue: number; worst_queue_t: number;
}
const elementCache = new WeakMap<readonly AggElement[], DesignElement[]>();
/** The plan's elements, lift banks merged, largest mean time lost first (ties by id). */
export function designElements(m: Pick<DesignModel, 'plan' | 'elements' | 'runs'>): DesignElement[] {
  const hit = elementCache.get(m.elements);
  if (hit) return hit;
  const lifts = m.elements.filter((e) => e.kind === 'lift'), out: DesignElement[] = [];
  const perSeed = (ids: ReadonlySet<string>) => m.runs.map((r) => r.delays.reduce((s, d) => s + (ids.has(d.id) ? d.delay_ps : 0), 0));
  const one = (members: AggElement[]): DesignElement => {
    const ids = new Set(members.map((e) => e.id)), e0 = members[0], at = e0.at[0];
    const ps = members.length > 1 ? perSeed(ids) : m.runs.map((r) => r.delays.find((d) => d.id === e0.id)?.delay_ps ?? 0);
    const longest = members.reduce((b, e) => (e.worst_queue > b.worst_queue ? e : b), e0);
    const bank = bankName(members.map((e) => e.id));
    const name = members.length > 1 ? `lift bank${bank ? ` ${bank}` : ` (${members.length} cars)`}${m.plan.levels.length > 1 && at ? ` on ${at.level}` : ''}` : elementName(m.plan, e0);
    const pts = members.map((e) => e.at[0]?.point ?? [0, 0]);
    return { id: members.length > 1 ? `bank:${members.map((e) => e.id).join('+')}` : e0.id, kind: e0.kind, name, level: at?.level ?? '', point: [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length],
      perSeed: ps, delay: m.runs.length ? statOf(ps) : e0.delay, members: [...members].sort((a, b) => b.delay.mean - a.delay.mean), worst_queue: longest.worst_queue, worst_queue_t: longest.worst_queue_t };
  };
  const levels = [...new Set(lifts.map((e) => e.at[0]?.level ?? ''))];
  for (const lv of levels) for (const g of linkGroups(lifts.filter((e) => (e.at[0]?.level ?? '') === lv), (e) => e.at[0]?.point ?? [0, 0])) out.push(one(g));
  for (const e of m.elements) if (e.kind !== 'lift') out.push(one([e]));
  out.sort((a, b) => b.delay.mean - a.delay.mean || (a.id < b.id ? -1 : 1));
  elementCache.set(m.elements, out);
  return out;
}
/**
 * The worst element (R5-FIX1, interim definition for the owner to confirm): the element with the highest N-seed mean
 * time lost queueing, a lift bank counted as one element (its cars summed per seed). Null when nobody queued. The Q2
 * Answer, the Q2 table row "Time lost at the worst element", pin Q2-1 and the A/B scorecard all use it.
 */
export function worstElement(m: Pick<DesignModel, 'plan' | 'elements' | 'runs'>): DesignElement | null {
  const w = designElements(m)[0];
  return w && w.delay.mean > 0 ? w : null;
}

export interface AggElement { id: string; kind: ElementDelay['kind']; label: string; at: ElementDelay['at']; width_m?: number;
  delay: Stat; waits: Stat; max_queue: Stat; worst_queue: number; worst_queue_t: number; seeds_with_delay: number }
export interface AggCrowd { room: string; tag: string; level: string; capacity: number; peak: Stat; peak_max: number; circulation: boolean }
/** Encounters per 1 m world cell (A: 0.25 m walk cells read as single dots; 1 m keeps true scale and countable numbers). */
export interface EncCell1m { level: string; x0: number; y0: number; planned: number; chance: number; copresence: number }
export const ENC_CELL_M = 1;

/** Denominators of a plan option (P6 review round 1, DS2): desks, people present, net area. */
export interface PeopleSummary {
  /** Anchors (desks, or unit doors on a residential floor). */
  desks: number;
  /** Per seed: mean people present in the rooms over the run window (Σ per_space.mean_occupancy, the same sum sim-core
   *  uses for encounter person-hours). Concurrent presence, not the people who came. */
  present_mean: number[];
  /** Per seed: distinct people who arrived (actor ids in the event log; sim-core `arrivedDistinct`, R3-FIX3): the
   *  per-person denominator. NaN for a model restored from a cache written before round 3. */
  arrived_distinct: number[];
  /** Per seed: building entries, re-entries included (run record `population.arrived`). */
  entries: number[];
  /** Per seed: most people in the rooms at once over the observer snapshots (Σ per-room count; every
   *  run.snapshot_every_s, 15 min in the scenes); NaN when not supplied. */
  present_peak: number[];
  /** Σ room polygon area of the modelled levels, circulation included (A: net internal area of the plate as drawn). */
  nia_m2: number;
  levels: number;
}

/** Most people in the rooms at once over a run: the largest Σ per-room count over its observer snapshots. */
export function presentPeak(snapshots: readonly { per_space: Record<string, number> }[]): number {
  let peak = 0;
  for (const s of snapshots) peak = Math.max(peak, Object.values(s.per_space).reduce((a, b) => a + b, 0));
  return snapshots.length ? peak : NaN;
}

const polyArea = (p: readonly Pt[]) => Math.abs(p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;

export function peopleSummary(plan: Plan, st: DesignStatic, records: readonly RunRecord[], peaks?: readonly number[], runs?: readonly Pick<DesignRun, 'arrived_distinct'>[]): PeopleSummary {
  return {
    desks: st.anchors.length,
    present_mean: records.map((r) => Object.values(r.summary.per_space).reduce((s, x) => s + x.mean_occupancy, 0)),
    arrived_distinct: records.map((_, i) => runs?.[i]?.arrived_distinct ?? NaN),
    entries: records.map((r) => r.population?.arrived ?? NaN),
    present_peak: records.map((_, i) => peaks?.[i] ?? NaN),
    nia_m2: plan.rooms.reduce((s, r) => s + polyArea(r.polygon), 0),
    levels: plan.levels.length,
  };
}

export interface DesignModel {
  plan: Plan; config: RunConfig; seeds: number[]; n: number;
  people: PeopleSummary;
  static: DesignStatic; runs: DesignRun[]; records: RunRecord[];
  defs: MetricDef[];
  /** Per metric key: values per seed (geometry: one value) and their Stat. */
  values: Record<string, number[]>;
  metrics: Record<string, Stat>;
  elements: AggElement[];
  crowd: AggCrowd[];
  /** Mean count per seed (per run window) in each 1 m cell. */
  enc: EncCell1m[];
  /** Held-in-a-crowd zones (item 3) and the café peak ÷ seats (item 4), derived by refreshModel. */
  held?: HeldZone[];
  cafe?: ReturnType<typeof cafeSeats>;
}

export function buildModel(plan: Plan, config: RunConfig, st: DesignStatic, runs: DesignRun[], records: RunRecord[], peaks?: readonly number[]): DesignModel {
  const defs = metricDefs(st.amenity.map((a) => a.tag));
  const stat = staticScalars(st), per = runs.map((r) => runScalars(r, plan));
  const values: Record<string, number[]> = {}, metrics: Record<string, Stat> = {};
  for (const d of defs) {
    if (d.kind === 'geometry') { if (d.key in stat && Number.isFinite(stat[d.key])) { values[d.key] = [stat[d.key]]; metrics[d.key] = exactStat(stat[d.key]); } continue; }
    const v = per.map((p) => (d.key in p ? p[d.key] : NaN));
    if (v.some(Number.isFinite)) { values[d.key] = v; metrics[d.key] = statOf(v); }
  }
  // Elements: a seed with no waits at an element lost 0 s there.
  const ids = new Map<string, ElementDelay>();
  for (const r of runs) for (const d of r.delays) if (!ids.has(d.id)) ids.set(d.id, d);
  const elements: AggElement[] = [...ids.values()].map((d) => {
    const ofSeed = runs.map((r) => r.delays.find((x) => x.id === d.id));
    let worst = 0, worstT = NaN;
    for (const x of ofSeed) if (x && x.max_queue > worst) { worst = x.max_queue; worstT = x.max_queue_t; }
    return { id: d.id, kind: d.kind, label: elementName(plan, d), at: d.at, width_m: d.width_m,
      delay: statOf(ofSeed.map((x) => x?.delay_ps ?? 0)), waits: statOf(ofSeed.map((x) => x?.waits ?? 0)), max_queue: statOf(ofSeed.map((x) => x?.max_queue ?? 0)),
      worst_queue: worst, worst_queue_t: worstT, seeds_with_delay: ofSeed.filter((x) => x && x.delay_ps > 0).length };
  }).sort((a, b) => b.delay.mean - a.delay.mean || (a.id < b.id ? -1 : 1));
  const circ = new Map(plan.rooms.map((x) => [x.id, x.is_circulation]));
  // A geometry-tier model (no runs yet, owner decision 2026-10-20) has no room peaks: none listed, so nothing prints NaN.
  const crowd: AggCrowd[] = !runs.length ? [] : plan.rooms.map((room) => {
    const peaks = runs.map((r) => r.crowding.find((c) => c.room === room.id)?.peak ?? 0);
    return { room: room.id, tag: room.tag, level: room.level, capacity: room.capacity, peak: statOf(peaks), peak_max: Math.max(0, ...peaks), circulation: !!circ.get(room.id) };
  });
  const encMap = new Map<string, EncCell1m>();
  for (const r of runs) for (const c of r.encounters.cells) {
    const x0 = Math.floor(c.x / ENC_CELL_M) * ENC_CELL_M, y0 = Math.floor(c.y / ENC_CELL_M) * ENC_CELL_M, k = `${c.level}:${x0}:${y0}`;
    const b = encMap.get(k) ?? { level: c.level, x0, y0, planned: 0, chance: 0, copresence: 0 };
    b.planned += c.planned / runs.length; b.chance += c.chance / runs.length; b.copresence += c.copresence / runs.length;
    encMap.set(k, b);
  }
  return refreshModel({ plan, config, seeds: records.map((r) => r.seed), n: runs.length, people: peopleSummary(plan, st, records, peaks, runs), static: st, runs, records, defs, values, metrics, elements, crowd, enc: [...encMap.values()] });
}

/**
 * The parts of a model this build derives from its runs (R5-FIX1, R5-FIX9), re-applied to a model restored from the
 * run-set cache: the metric registry (labels, plain units) and the worst element — one element, its per-seed values feed
 * the Q2 row and the scorecard; the mean of the per-run maxima stays for the evidence drawer only, under its own key.
 */
export function refreshModel(m: DesignModel): DesignModel {
  const values = { ...m.values }, metrics = { ...m.metrics };
  const set = (k: string, v: number[] | null) => { if (v && v.some(Number.isFinite)) { values[k] = v; metrics[k] = statOf(v); } else { delete values[k]; delete metrics[k]; } };
  const w = worstElement(m);
  if (w) { values.queue_delay_worst_ps = w.perSeed; metrics.queue_delay_worst_ps = statOf(w.perSeed); }
  else { delete values.queue_delay_worst_ps; delete metrics.queue_delay_worst_ps; }
  const wr = m.runs.map((r) => (r.delays.length ? Math.max(...r.delays.map((d) => d.delay_ps)) : 0));
  if (wr.length) { values.queue_delay_worst_run_ps = wr; metrics.queue_delay_worst_run_ps = statOf(wr); }
  // Held in a crowd (item 3): zones by N-seed mean; the worst zone's per-seed values feed its row.
  const held = heldZones(m);
  set('held_worst_ps', held?.[0] && held[0].stat.mean > 0 ? held[0].perSeed : null);
  const cafeRooms = new Set(m.plan.rooms.filter((r) => r.tag === 'cafe-kitchen').map((r) => r.id));
  set('held_cafe_ps', held && cafeRooms.size ? m.runs.map((r) => r.held!.rooms.reduce((s, z) => s + (z.room && cafeRooms.has(z.room) ? z.s : 0), 0)) : null);
  // Café peak ÷ seats (item 4): the café / kitchen room with the highest mean ratio.
  const cafe = cafeSeats(m);
  set('cafe_peak_per_seat', cafe ? cafe.perSeed : null);
  // Density-adjusted outside-WC encounter rate (items 1, 6): ÷ people present per 100 m² of the plate, per seed.
  const nw = values.encounters_nonwc_per_ph, nia = m.people?.nia_m2 ?? 0;
  set('encounters_nonwc_density', nw && nia > 0 ? nw.map((x, i) => { const dens = (100 * (m.people.present_mean[i] ?? NaN)) / nia; return dens > 0 ? x / dens : NaN; }) : null);
  return { ...m, defs: metricDefs(m.static.amenity.map((a) => a.tag)), values, metrics, held, cafe };
}

/** One zone (room) where people are held by full density cells (owner decision 2026-10-20, item 3). */
export interface HeldZone { room: string | null; level: string; name: string;
  /** Held person-seconds per seed and their mean ± CI. */ perSeed: number[]; stat: Stat;
  /** Per person who arrived (s a day per person), per seed → mean ± CI. */ perPerson: Stat }
/** Held zones of a model, largest N-seed mean first ([] = nobody held); undefined when the runs carry no held record
 *  (a run set restored from an older cache): the held rows then drop instead of reading 0. */
export function heldZones(m: Pick<DesignModel, 'plan' | 'runs' | 'people'>): HeldZone[] | undefined {
  if (!m.runs.length || m.runs.some((r) => !r.held)) return undefined;
  const keys = new Map<string, { room: string | null; level: string }>();
  for (const r of m.runs) for (const z of r.held!.rooms) keys.set(`${z.level}:${z.room ?? ''}`, { room: z.room, level: z.level });
  const arr = m.people?.arrived_distinct ?? [];
  return [...keys.values()].map((k) => {
    const perSeed = m.runs.map((r) => r.held!.rooms.find((z) => z.room === k.room && z.level === k.level)?.s ?? 0);
    const room = k.room ? m.plan.rooms.find((x) => x.id === k.room) : undefined;
    return { ...k, name: room ? displayName(room) : `outside the rooms (${k.level})`, perSeed, stat: statOf(perSeed), perPerson: statOf(perSeed.map((s, i) => (arr[i] > 0 ? s / arr[i] : NaN))) };
  }).sort((a, b) => b.stat.mean - a.stat.mean || ((a.room ?? '') < (b.room ?? '') ? -1 : 1));
}

/** Seat targets of a room. */
export const seatsOf = (plan: Plan, room: string) => plan.targets.filter((t) => t.room === room && t.type === 'seat').length;
/** The café / kitchen with the highest mean peak ÷ seats (item 4); null when no café room has seats. */
export function cafeSeats(m: Pick<DesignModel, 'plan' | 'runs'>): { room: string; name: string; seats: number; perSeed: number[]; peak: Stat } | null {
  let best: { room: string; name: string; seats: number; perSeed: number[]; peak: Stat } | null = null;
  for (const r of m.plan.rooms.filter((x) => x.tag === 'cafe-kitchen')) {
    const seats = seatsOf(m.plan, r.id);
    if (!seats || !m.runs.length) continue;
    const peaks = m.runs.map((run) => run.crowding.find((c) => c.room === r.id)?.peak ?? 0), perSeed = peaks.map((p) => p / seats);
    const mean = perSeed.reduce((a, b) => a + b, 0) / perSeed.length;
    if (!best || mean > best.perSeed.reduce((a, b) => a + b, 0) / best.perSeed.length) best = { room: r.id, name: displayName(r), seats, perSeed, peak: statOf(peaks) };
  }
  return best;
}
