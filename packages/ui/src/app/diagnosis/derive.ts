// Plan diagnosis (owner decisions 2026-10-21 / 2026-10-22: "rebuild tabs 1–4 as this Plan diagnosis page (recommendation
// first, ranked problem cards with benchmarks and design moves, Test this → opening the What-if, what already works,
// details behind a link). Ranking rule: people affected × time lost, then confidence.").
//
// Pure derivation, no DOM: from the design model of one plan option (and, when there is one, its A/B partner, the A/B
// scorecard rows and the robustness check) to ranked problem cards, the "what already works" list and the A/B header.
// Every problem is a finding of the existing design review (findings.ts: thresholds, materiality, artefacts) or a
// geometry walk on which this plan is clearly and materially worse than its partner (scorecard.ts). No simulation-model
// change: every number here is already in the model; the only new numbers are the trip rates of the ranking (TRIPS).
//
// RANKING (one place: rankProblems):
//   score = people affected × time lost per person per day   [person-seconds a day]
//   1. a building-code failure (egress over the limit) ranks first;
//   2. quantified problems before problems whose time lost is not quantified;
//   3. quantified: by the score in whole person-minutes a day, Math.round(score / 60), largest first;
//      not quantified: by people affected, largest first;
//   4. then by confidence: geometry · exact, then sourced behaviour, then assumption-driven;
//   5. then by id (stable).
// People affected and time lost per type:
//   walk (core, amenity):   people = the desks of the far group; time = (group mean walk − benchmark walk) × walks a day
//                           (amenity: 2 one-way walks per visit × visits a day; core: one-way walks a day), TRIPS below;
//   café over its seats:    people = people who arrived; time = held-in-a-crowd seconds in the café ÷ people who arrived
//                           (when nobody is held: people = people without a seat at the peak, time not quantified);
//   held in a crowd:        people = people who arrived; time = the zone's held seconds per person who arrived;
//   queue (door, stair,     people = waits a day; time = time lost ÷ waits (lift banks are a lift-spec matter: header /
//   service point):         "what already works", never a card);
//   rooms over places:      people = extra people at the peak (Σ peak − places); time = the room kind's time per visit
//                           (dwell_per_visit) when the config has one, else not quantified;
//   egress over the code:   people = desks over the limit; code failure (rank 1).
import { centroid, sharedBoundary, type Plan, type Pt, type RunConfig } from '@behavior-sim/sim-core';
import { egressOf, exitWords, findings as deriveFindings, sideOf, zonesOf, roomIdAt, clockOf, anchorNoun, type Finding } from '../design/findings';
import { amenityLabel, designElements, seatsOf, type DesignModel } from '../design/model';
import { findingConfidence, metricConfidence, rowConfidence, type Confidence, type ConfidenceClass } from '../design/confidence';
import { THRESHOLDS as T, liftInterval, material } from '../design/thresholds';
import { statOf } from '../design/stats';
import { rowVerdict, type Row } from '../../ab/scorecard';
import { ASSUMPTIONS, type RowRobustness } from '../../ab/robustness';
import { displayName, roomName } from '../names';

// ---------------------------------------------------------------------------------------------------------------------
// Trip rates of the ranking

/** Meeting-room visits a day per person (A): the generator books two meetings a day per floor (S16), which says nothing
 *  about how often a person walks to a meeting room; one visit a day is the ranking's assumption, named on the card. */
export const MEETING_VISITS_PER_DAY = 1;
/** Visits a day to an amenity kind the config has no rate for (A). */
export const OTHER_VISITS_PER_DAY = 1;

export interface TripRate { perDay: number; /** One-way walks (core) instead of round trips (amenities). */ oneWay: boolean; source: string; assumption: boolean }

/** Walks a day per person behind the "time lost" of a walk problem, with the source of each rate. */
export function tripRate(config: RunConfig, kind: string): TripRate {
  const per = config.parameters.intermediate.per_day, L = config.parameters.lunch;
  const lunchCafe = L.p * (L.location['cafe-kitchen'] ?? 0), lunchOut = L.p * (L.location.out ?? 0);
  if (kind === 'core') return { perDay: 2 + 2 * lunchOut, oneWay: true, source: `arrive and leave (2 walks) + lunch out of the building ${fx(L.p, 2)} × ${fx(L.location.out ?? 0, 2)} × 2 walks (lunch shares: assumption)`, assumption: true };
  if (kind === 'wc') return { perDay: per.wc ?? 0, oneWay: false, source: `${fx(per.wc ?? 0, 1)} WC visits a day (Tabak 2008)`, assumption: false };
  if (kind === 'cafe-kitchen') return { perDay: (per['cafe-kitchen'] ?? 0) + lunchCafe, oneWay: false, source: `${fx(per['cafe-kitchen'] ?? 0, 1)} drinks a day (Tabak 2008) + lunch in the café ${fx(L.p, 2)} × ${fx(L.location['cafe-kitchen'] ?? 0, 2)} (assumption)`, assumption: true };
  if (kind === 'print-aux') return { perDay: per['print-aux'] ?? 0, oneWay: false, source: `${fx(per['print-aux'] ?? 0, 1)} print visits a day (assumption)`, assumption: true };
  if (kind === 'meeting') return { perDay: MEETING_VISITS_PER_DAY, oneWay: false, source: `${MEETING_VISITS_PER_DAY} meeting-room visit a day (assumption)`, assumption: true };
  const own = per[kind as keyof typeof per];
  return own !== undefined ? { perDay: own, oneWay: false, source: `${fx(own, 1)} visits a day (run config)`, assumption: false }
    : { perDay: OTHER_VISITS_PER_DAY, oneWay: false, source: `${OTHER_VISITS_PER_DAY} visit a day (assumption)`, assumption: true };
}
/** Walks a day of a rate: round trips count two one-way walks. */
export const walksPerDay = (r: TripRate) => (r.oneWay ? r.perDay : 2 * r.perDay);

// ---------------------------------------------------------------------------------------------------------------------
// Types

/** A move with no preloaded template yet (owner question open): "Test this →" opens the Plan tools with this note. */
export const TIER2_NOTE = 'this move needs plan editing: draw it with the Plan tools (no preloaded template yet)';
/** A move a what-if cannot test (spec §11.2 "Preloaded moves", `new-plan` row). */
export const NEW_PLAN_NOTE = 'needs a new plan option (not a what-if)';
/**
 * What "Test this →" does (spec §11.2, owner 2026-10-22, tier 2): preload an element edit, preload a plan-edit
 * template's expansion (`ui/src/whatif/templates.ts`; the user adjusts `params` in the What-if), or say the move needs a
 * new plan option.
 */
export type MoveAction =
  | { kind: 'element'; preset: string; level: string; segment: [Pt, Pt]; note: string }
  | { kind: 'plan-edit'; template: string; params: Record<string, unknown> }
  | { kind: 'new-plan'; note: typeof NEW_PLAN_NOTE };
export interface Move {
  title: string; effect: string;
  /** null = no preloaded action: "No change needed", or a manual plan edit (`manual`). */ action: MoveAction | null;
  /** A plan edit without a template yet: "Test this →" opens the Plan tools with this note. */ manual?: string;
}

export type ProblemKind = 'egress' | 'core' | 'amenity' | 'cafe' | 'held' | 'queue' | 'rooms';
export interface HighlightRoom { id: string; role: 'selected' | 'amenity' | 'service' }
export interface Problem {
  id: string; kind: ProblemKind;
  /** Findings of the design review the card is built on (empty for a partner-only walk problem). */
  findings: string[];
  rank: number;
  title: string;
  /** Short words for the pin and the recommendation ("Coffee Bar", "far from a WC"). */
  tag: string; short: string;
  /** Text with **bold** marks. */
  where: string; why: string;
  people: number;
  /** Seconds lost per person a day; null = not quantified. */
  perPerson_s: number | null;
  /** people × perPerson_s [person-seconds a day]; null = not quantified. */
  score: number | null;
  code: boolean;
  /** How the time lost was counted (trip rate and its source). */
  rankBasis: string;
  bench: string[];
  moves: Move[];
  confidence: Confidence;
  /** Robustness of the A/B rows behind it (only with a robustness result). */
  robust: { status: 'holds' | 'depends' | 'not tested' | 'pending'; text: string } | null;
  /** "5-seed mean", "exact, from the drawing". */
  seeds: string;
  level: string; pin: Pt;
  rooms: HighlightRoom[];
  desks: { level: string; point: Pt }[];
  /** The café chart: occupancy through the day (mean over the seeds that kept their snapshots). */
  chart?: { room: string; seats: number; curve: CurvePoint[]; seeds: number };
  /** Scorecard row keys behind the card (robustness, trade-offs). */
  rowKeys: string[];
}
export interface Works { head: string; detail: string }
export interface Capacity { desks: number; nia_m2: number; m2PerDesk: number; noun: string }
export interface Diagnosis { capacity: Capacity; problems: Problem[]; works: Works[]; seeds: string; simulated: boolean }

export interface Side { model: DesignModel; findings?: readonly Finding[]; /** "A · private offices". */ name: string }
export interface DiagInput extends Side {
  other?: Side | null;
  /** Scorecard rows with the PARTNER as A and THIS plan as B (`scorecardRows(other, this)`): "worse" = this plan worse. */
  rows?: readonly Row[] | null;
  robust?: ReadonlyMap<string, RowRobustness> | null;
  /** People in the café room per snapshot through the day (occupancyCurve), when the seeds kept their snapshots. */
  cafeCurve?: { curve: CurvePoint[]; seeds: number } | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Formatting

/** Fixed-decimal number with thousands separators (en-CA, so tests read the same everywhere). */
export function fx(v: number, d = 0): string {
  if (!Number.isFinite(v)) return '–';
  return v.toLocaleString('en-CA', { minimumFractionDigits: d, maximumFractionDigits: d });
}
const pctOf = (v: number) => `${fx(100 * v)} %`;
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const plural = (n: number, one: string, many = `${one}s`) => (Math.round(n) === 1 ? one : many);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const deskWord = (m: DesignModel) => (anchorNoun(m) === 'units' ? 'units' : 'desks');
const oneDesk = (m: DesignModel) => (anchorNoun(m) === 'units' ? 'unit' : 'desk');

// ---------------------------------------------------------------------------------------------------------------------
// Ranking

export const CONF_ORDER: Record<ConfidenceClass, number> = { geometry: 0, sourced: 1, assumption: 2, artefact: 3 };
/** The ranking rule (header comment): code first, quantified first, person-minutes a day, people, confidence, id. */
export function compareProblems(a: Pick<Problem, 'id' | 'code' | 'score' | 'people' | 'confidence'>, b: Pick<Problem, 'id' | 'code' | 'score' | 'people' | 'confidence'>): number {
  if (a.code !== b.code) return a.code ? -1 : 1;
  const qa = a.score !== null, qb = b.score !== null;
  if (qa !== qb) return qa ? -1 : 1;
  const d = qa ? Math.round(b.score! / 60) - Math.round(a.score! / 60) : Math.round(b.people) - Math.round(a.people);
  if (d) return d;
  return CONF_ORDER[a.confidence.cls] - CONF_ORDER[b.confidence.cls] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
export function rankProblems<P extends Pick<Problem, 'id' | 'code' | 'score' | 'people' | 'confidence'> & { rank: number }>(ps: P[]): P[] {
  const out = [...ps].sort(compareProblems);
  out.forEach((p, i) => { p.rank = i + 1; });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Robustness and confidence words

/** Robustness of a card from the rows behind it: any "depends" wins; all "holds" → holds; else not tested / pending. */
export function robustOf(keys: readonly string[], robust: ReadonlyMap<string, RowRobustness> | null | undefined): Problem['robust'] {
  if (!robust || !robust.size) return null;
  const rs = keys.map((k) => robust.get(k)).filter((r): r is RowRobustness => !!r);
  if (!rs.length) return null;
  const dep = rs.find((r) => r.status === 'depends');
  if (dep) return { status: 'depends', text: `depends on ${[...new Set(dep.flips.map((f) => ASSUMPTIONS[f.assumption]))].join(', ')}` };
  const tested = rs.filter((r) => r.status !== 'not tested');
  if (tested.length && tested.every((r) => r.status === 'holds')) return { status: 'holds', text: `holds under all ${tested[0].total} tested assumptions` };
  if (tested.some((r) => r.status === 'pending')) { const r = tested.find((x) => x.status === 'pending')!; return { status: 'pending', text: `holds so far (${r.finished} of ${r.total} tested)` }; }
  return { status: 'not tested', text: 'not tested: too close to call between the two options' };
}

export type ConfWord = 'High' | 'Medium' | 'Low' | '';
/** Confidence word of a trade-off (owner 2026-10-22: geometry + holds → High, assumption + holds → Medium, depends →
 *  Low). Decided here (recorded): geometry is High without a check (no assumption can move it); sourced + holds → Medium;
 *  sourced / assumption without a robustness result → no word (the class chip alone). */
export function confWord(cls: ConfidenceClass, robust: Problem['robust']): ConfWord {
  if (robust?.status === 'depends') return 'Low';
  if (cls === 'geometry') return 'High';
  if (cls === 'artefact') return 'Low';
  if (robust?.status === 'holds') return 'Medium';
  return '';
}

// ---------------------------------------------------------------------------------------------------------------------
// Helpers on the model

const worstTenth = <R,>(rows: R[], key: (r: R) => number) => [...rows].sort((a, b) => key(b) - key(a)).slice(0, Math.max(1, Math.ceil(rows.length / 10)));
const arrivedOf = (m: DesignModel) => statOf((m.people?.arrived_distinct ?? []).filter(Number.isFinite)).mean;
const seedsText = (m: DesignModel) => (m.n > 1 ? `${m.n}-seed mean` : m.n === 1 ? '1 simulated day' : 'plan geometry');
const EXACT = 'exact, from the drawing';
const roomById = (p: Plan, id: string | null | undefined) => (id ? p.rooms.find((r) => r.id === id) : undefined);
const areaOf = (pg: readonly Pt[]) => Math.abs(pg.reduce((s, q, i) => { const r = pg[(i + 1) % pg.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
const centreOf = (pts: readonly Pt[]): Pt => [mean(pts.map((p) => p[0])), mean(pts.map((p) => p[1]))];
/** Plain room name without its number code ("Coffee Bar", "Open Plan (east wing north)"). */
const nameOf = (p: Plan, id: string) => roomName(p, id);
/** Where a point sits, in words ("the centre of the plate", "the east end of the west wing"). */
function placeWords(p: Plan, level: string, pt: Pt): string {
  const s = sideOf(p, level, pt);
  return s === 'middle of the plate' ? 'the centre of the plate' : `the ${s}`;
}
/** The pin of a desk group: its centroid when that lies in one of their rooms, else the desk nearest it. */
function groupPin(p: Plan, level: string, pts: readonly Pt[]): Pt {
  const c = centreOf(pts);
  if (roomIdAt(p, level, c) && pts.some((q) => roomIdAt(p, level, q) === roomIdAt(p, level, c))) return c;
  return pts.reduce((b, q) => (Math.hypot(q[0] - c[0], q[1] - c[1]) < Math.hypot(b[0] - c[0], b[1] - c[1]) ? q : b), pts[0]);
}
/** Rooms sharing a door with a room (that open onto it). */
const openOnto = (p: Plan, id: string) => new Set(p.doors.filter((d) => d.rooms.includes(id)).flatMap((d) => d.rooms).filter((r) => r !== id)).size;
/** A segment along a room's long axis through its centroid, `len` long (for a preloaded screen). */
function longAxisSegment(pg: readonly Pt[], len: number): [Pt, Pt] {
  const xs = pg.map((q) => q[0]), ys = pg.map((q) => q[1]);
  const c = centroid(pg as Pt[]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const L = Math.min(len, 0.6 * Math.max(w, h)), r = (v: number) => Math.round(v * 1000) / 1000;
  return w >= h ? [[r(c[0] - L / 2), r(c[1])], [r(c[0] + L / 2), r(c[1])]] : [[r(c[0]), r(c[1] - L / 2)], [r(c[0]), r(c[1] + L / 2)]];
}
/** A plan-edit move that preloads a template (§11.2 table). */
const planEdit = (title: string, effect: string, template: string, params: Record<string, unknown>): Move => ({ title, effect, action: { kind: 'plan-edit', template, params } });
/** A move the what-if cannot test (§11.2 `new-plan` row). */
const newPlan = (title: string, effect: string): Move => ({ title, effect, action: { kind: 'new-plan', note: NEW_PLAN_NOTE } });
/** A plan edit with no template yet (owner question open): opens the Plan tools. */
const manual = (title: string, effect: string, ..._template: unknown[]): Move => ({ title, effect, action: null, manual: TIER2_NOTE });

// ---- template parameters from the plan (defaults A, §11.2 table; the user adjusts them in the What-if) ----
/** An id not yet used in `ids`: `base`, then `base-2`, `base-3` … */
function freshId(ids: Iterable<string>, base: string): string {
  const used = new Set(ids);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}
const ADD_ROOM: Record<'meeting' | 'wc' | 'cafe-kitchen', { key: string; label: string; w: number; d: number; capacity: number }> = {
  meeting: { key: 'meet', label: 'Meeting Room', w: 3.6, d: 3.0, capacity: 6 },
  wc: { key: 'wc', label: 'WC', w: 1.8, d: 2.2, capacity: 1 },
  'cafe-kitchen': { key: 'coffee', label: 'Kitchenette', w: 2.4, d: 3.0, capacity: 4 },
};
/** add-room parameters: a room of `tag` against the wall nearest `pin` (a point in the room it is carved from). */
function addRoomParams(p: Plan, tag: keyof typeof ADD_ROOM, level: string, pin: Pt): Record<string, unknown> {
  const d = ADD_ROOM[tag], id = freshId(p.rooms.map((r) => r.id), `${level}-${d.key}-new`);
  return { level, pin: [pin[0], pin[1]], tag, label: d.label, w: d.w, d: d.d, capacity: d.capacity, id, door_id: freshId(p.doors.map((x) => x.id), `${id}-door`) };
}
/** grow-room is preloaded only for a room whose targets are stated (owner question open for derived seats). */
const statedSeats = (p: Plan, room: string) => p.targets.some((t) => t.room === room && !t.auto_generated);
/** clear-walkway route: from the room's busiest door (most queueing, else the first) to its counter, else its long axis. */
function walkwayRoute(m: DesignModel, roomId: string): Pt[] {
  const p = m.plan, room = roomById(p, roomId)!;
  const counter = p.targets.find((t) => t.room === roomId && t.type === 'counter');
  const doors = p.doors.filter((d) => d.rooms.includes(roomId));
  if (counter && doors.length) {
    const delay = new Map(designElements(m).map((e) => [e.id, e.delay.mean]));
    const d = doors.reduce((b, x) => ((delay.get(x.id) ?? 0) > (delay.get(b.id) ?? 0) ? x : b), doors[0]);
    return [[(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2], counter.point as Pt];
  }
  return longAxisSegment(room.polygon, Infinity);
}
/** add-service-point parameters: the counter's second place 1.2 m along the wall nearest the counter. */
function servicePointParams(p: Plan, spId: string): Record<string, unknown> | null {
  const sp = p.service_points.find((s) => s.id === spId), t = sp && p.targets.find((x) => x.id === sp.target);
  const room = t && roomById(p, t.room);
  if (!sp || !t || !room) return null;
  const es = room.polygon.map((a, i) => [a, room.polygon[(i + 1) % room.polygon.length]] as [Pt, Pt]);
  const dPt = (q: Pt, [a, b]: [Pt, Pt]) => { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy, u = L2 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2)) : 0; return Math.hypot(q[0] - a[0] - u * dx, q[1] - a[1] - u * dy); };
  const [a, b] = es.reduce((best, e) => (dPt(t.point as Pt, e) < dPt(t.point as Pt, best) ? e : best), es[0]);
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { service_point: sp.id, along: [(b[0] - a[0]) / L, (b[1] - a[1]) / L], target_id: freshId(p.targets.map((x) => x.id), `${t.id}-2`), id: freshId(p.service_points.map((x) => x.id), `${sp.id}-2`) };
}
/** merge-rooms: the two adjacent over-capacity rooms with the smallest combined area (null when none are adjacent). */
function mergePair(p: Plan, rooms: readonly string[]): [string, string] | null {
  let best: [string, string] | null = null, bestA = Infinity;
  for (let i = 0; i < rooms.length; i++)
    for (let j = i + 1; j < rooms.length; j++) {
      const a = roomById(p, rooms[i]), b = roomById(p, rooms[j]);
      if (!a || !b || a.level !== b.level || sharedBoundary(a.polygon, b.polygon, p.epsilon_m) <= p.epsilon_m) continue;
      const A = a.area_m2 + b.area_m2;
      if (A < bestA) { bestA = A; best = [a.id, b.id]; }
    }
  return best;
}
const assumeText = (c: Confidence) => c.assumptions.map((a) => a.replace(/\s*\(.*$/, '').replace(/:.*/, '')).join('; ');

// ---------------------------------------------------------------------------------------------------------------------
// Problems

/** The café / kitchen with seats and its numbers (peak, seats, held seconds). */
function cafeOf(m: DesignModel) {
  const c = m.cafe;
  if (!c) return null;
  const room = roomById(m.plan, c.room)!;
  const held = (m.held ?? []).find((h) => h.room === c.room);
  return { ...c, room: c.room, area: areaOf(room.polygon), ratio: mean(c.perSeed), held, level: room.level, point: centroid(room.polygon) as Pt };
}

export function diagnose(input: DiagInput): Diagnosis {
  const m = input.model, plan = m.plan, cfg = m.config, other = input.other ?? null, om = other?.model ?? null;
  const fs = (input.findings ?? deriveFindings(m)).filter((f) => !f.artefact && !f.immaterial);
  const rows = new Map((input.rows ?? []).map((r) => [r.key, r]));
  const robust = input.robust ?? null;
  const simulated = m.n > 0, arrived = arrivedOf(m), seeds = seedsText(m), noun = deskWord(m), one = oneDesk(m);
  const out: Problem[] = [];
  const worse = (key: string) => { const r = rows.get(key); return !!r && rowVerdict(r) === 'worse'; };
  const base = (p: Omit<Problem, 'rank' | 'robust' | 'seeds'> & { seeds?: string }): Problem => ({ ...p, rank: 0, robust: robustOf(p.rowKeys, robust), seeds: p.seeds ?? seeds });
  const eg = egressOf(m), oeg = om ? egressOf(om) : null;
  const codeLine = (fail: boolean) => `Code: ${T.egress_travel_m_sprinklered.value} m to an exit (sprinklered; ${T.egress_travel_m.value} m if not) — ${fail ? 'fails' : 'passes'}`;

  // (1) Egress over the code limit.
  const fe = fs.find((f) => f.id === 'egress-over');
  if (fe && eg) {
    const far = eg.over.reduce((b, r) => (r.exit!.m > b.exit!.m ? r : b), eg.over[0]), lv = far.level, side = placeWords(plan, lv, far.point);
    out.push(base({ id: 'egress', kind: 'egress', findings: [fe.id], title: `${eg.over.length} ${plural(eg.over.length, one, noun)} ${eg.over.length === 1 ? 'is' : 'are'} beyond the code exit distance`,
      tag: 'Exit distance', short: `${eg.over.length} ${plural(eg.over.length, one, noun)} beyond the code exit distance`,
      where: `${eg.over.length} ${plural(eg.over.length, one, noun)} in ${zonesOf(plan, eg.over.map((r) => r.room))} (shaded)`,
      why: `The farthest ${one} is **${fx(far.exit!.m, 1)} m** from ${exitWords(m.plan)}; the code allows ${eg.limit} m with sprinklers (sprinklers assumed) and ${eg.limit40} m without. A building-code failure ranks first.`,
      people: eg.over.length, perPerson_s: null, score: null, code: true, rankBasis: 'building-code failure: ranked first',
      bench: [codeLine(true), ...(oeg ? [`${other!.name}: farthest ${fx(oeg.max, 1)} m`] : [])],
      moves: [newPlan(`Add an exit stair near ${side}`, `brings the ${noun} under ${eg.limit} m (estimated)`), newPlan(`Move the core toward ${side}`, 'shortens every route on that side (estimated)')],
      confidence: findingConfidence(fe, m), seeds: EXACT, level: lv, pin: groupPin(plan, lv, eg.over.filter((r) => r.level === lv).map((r) => r.point)),
      rooms: [], desks: eg.over.map((r) => ({ level: r.level, point: r.point })), rowKeys: ['egress_max_m', 'egress_over_sprinklered'] }));
  }

  // (2) Far from a stair or lift (relative core rule), per level; the plate-crossing rule when it fires alone.
  const core = tripRate(cfg, 'core'), coreWalks = walksPerDay(core);
  for (const lv of m.static.core.levels) {
    const f = fs.find((x) => x.id === `core-far-${lv.level}`) ?? fs.find((x) => x.id === `core-cross-${lv.level}`);
    if (!f) continue;
    const rowsL = m.static.core.rows.filter((r) => r.level === lv.level && r.core);
    const group = f.id.startsWith('core-far') ? worstTenth(rowsL, (r) => r.core!.s) : rowsL.filter((r) => r.crosses_plate);
    if (!group.length) continue;
    const g = mean(group.map((r) => r.core!.s)), avg = lv.core_s.mean, dt = Math.max(0, g - avg) * coreWalks;
    const zone = zonesOf(plan, group.map((r) => r.room)), pin = groupPin(plan, lv.level, group.map((r) => r.point)), side = placeWords(plan, lv.level, pin);
    const codeOk = !!eg && !eg.over.length;
    const oc = om ? statOf(om.static.core.rows.filter((r) => r.core).map((r) => r.core!.s)).mean : NaN;
    out.push(base({ id: `core-${lv.level}`, kind: 'core', findings: [f.id], title: `${cap(zone)} ${/ and /.test(zone) ? 'are' : 'is'} farthest from a stair or lift`,
      tag: 'Far from a stair', short: `${zone} ${/ and /.test(zone) ? 'are' : 'is'} far from a stair or lift`,
      where: `${group.length} ${plural(group.length, one, noun)} in ${zone} (shaded)${m.plan.levels.length > 1 ? ` on ${lv.level}` : ''}`,
      why: `About **${fx(g)} s** to the nearest stair or lift, against **${fx(avg)} s** on average.${codeOk ? ` A comfort cost, not a code one: the farthest ${one} is **${fx(eg!.max, 1)} m** from ${exitWords(m.plan)}.` : ''}`,
      people: group.length, perPerson_s: dt, score: dt * group.length, code: false, rankBasis: `${fx(coreWalks, 2)} walks a day through a stair or lift: ${core.source}`,
      bench: [...(eg ? [codeLine(eg.over.length > 0)] : []), `Floor average: ${fx(avg)} s`, ...(om ? [`${other!.name}: ${fx(oc)} s average${oeg ? `, farthest exit ${fx(oeg.max, 1)} m` : ''}`] : [])],
      moves: f.noLever && codeOk ? [{ title: 'No change needed at this density', effect: `a comfort cost only; revisit if ${zone} gains ${noun}`, action: null }]
        : [newPlan(`Add a stair nearer ${side}`, `brings these ${noun} to about the floor average (estimated)`), newPlan('Make the plate shallower on that side', 'shorter routes to the core (estimated)')],
      confidence: findingConfidence(f, m), seeds: EXACT, level: lv.level, pin, rooms: [], desks: group.map((r) => ({ level: r.level, point: r.point })), rowKeys: ['core_walk_p90_s', 'core_walk_mean_s'] }));
  }

  // (3) Far from an amenity: the relative rule (far tenth), the other-level rule, or clearly worse than the partner.
  for (const a of m.static.amenity) {
    const rowsA = a.rows.filter((r) => r.trip);
    if (!rowsA.length) continue;
    const fFar = fs.find((x) => x.id === `amenity-far-${a.tag}`), fLvl = fs.find((x) => x.id === `amenity-level-${a.tag}`);
    const key = `amenity_${a.tag}_mean_s`, vsOther = !!om && !!om.static.amenity.find((x) => x.tag === a.tag)?.rows.some((r) => r.trip) && worse(key);
    if (!fFar && !fLvl && !vsOther) continue;
    const label = amenityLabel(a.tag), rate = tripRate(cfg, a.tag), walks = walksPerDay(rate);
    const oa = om?.static.amenity.find((x) => x.tag === a.tag);
    const orows = oa?.rows.filter((r) => r.trip) ?? [], omax = orows.length ? Math.max(...orows.map((r) => r.trip!.s)) : NaN;
    let group = rowsA, ref = a.s.mean, mode: 'far' | 'level' | 'other' = 'far';
    if (fLvl) { const lvlOf = new Map(a.rooms.map((id) => [id, roomById(plan, id)?.level])); group = rowsA.filter((r) => r.trip!.levels > 0 || lvlOf.get(r.trip!.ref) !== r.level); const rest = rowsA.filter((r) => !group.includes(r)); ref = rest.length ? mean(rest.map((r) => r.trip!.s)) : 0; mode = 'level'; }
    else if (fFar) group = worstTenth(rowsA, (r) => r.trip!.s);
    else { group = rowsA.filter((r) => r.trip!.s > omax + 0.05); if (!group.length) group = rowsA.filter((r) => r.trip!.s > oa!.s.mean); ref = oa!.s.mean; mode = 'other'; }
    if (!group.length) continue;
    const g = mean(group.map((r) => r.trip!.s)), dt = Math.max(0, g - ref) * walks;
    const lv = group[0].level, pin = groupPin(plan, lv, group.map((r) => r.point)), zone = zonesOf(plan, group.map((r) => roomIdAt(plan, r.level, r.point))), side = placeWords(plan, lv, pin);
    const seatsHere = a.rooms.reduce((s, id) => s + seatsOf(plan, id), 0), seatsThere = oa && om ? oa.rooms.reduce((s, id) => s + seatsOf(om.plan, id), 0) : 0;
    const share = group.length / rowsA.length;
    const title = mode === 'level' ? `${pctOf(share)} of ${noun} must change floor to reach a ${label}`
      : mode === 'other' ? (share >= 0.5 ? `Most ${noun} are a long walk from a ${label}` : `${group.length} ${plural(group.length, one, noun)} are a longer walk from a ${label} than in ${other!.name}`)
      : `${cap(zone)} ${/ and /.test(zone) ? 'are' : 'is'} far from the ${label}${a.tag === 'wc' ? 's' : ''}`;
    const seatLine = a.tag === 'meeting' && seatsHere > 0 && om && seatsThere > 0 ? ` The plan has ${fx(seatsHere / m.people.desks, 2)} ${label} seats per ${one}, against ${fx(seatsThere / om.people.desks, 2)} in ${other!.name}.` : '';
    const why = mode === 'other'
      ? `Every ${one} in ${other!.name} is within **${fx(omax)} s** of a ${label}. Here **${group.length} ${noun} (${pctOf(share)})** are farther than that: the average walk is **${fx(a.s.mean)} s** against ${fx(oa!.s.mean)} s, and the far tenth walk **${fx(a.s.p90)} s** each way.${seatLine}`
      : mode === 'level' ? `These ${noun} walk about **${fx(g)} s** each way, changing floor, against ${fx(ref)} s for the rest.`
      : `These ${noun} walk about **${fx(g)} s** each way to a ${label}, against **${fx(a.s.mean)} s** for the floor on average — on every trip, every day.${seatLine}`;
    const moves: Move[] = a.tag === 'meeting'
      ? [planEdit(`Turn part of ${zone} into 4–6 seat ${label}s`, `brings most shaded ${noun} back to about ${fx(oa ? oa.s.mean : a.s.mean)} s; costs some ${noun} (estimated)`, 'add-room', addRoomParams(plan, 'meeting', lv, pin)),
        ...(a.rooms.some((id) => seatsOf(plan, id) >= 10) ? [manual(`Split the largest ${label} and move half toward ${side}`, 'same seats, shorter average walk (estimated)')] : [])]
      : a.tag === 'cafe-kitchen' ? [planEdit(`Add a second coffee point near ${side}`, `the shaded ${noun} walk about the floor average (estimated)`, 'add-room', addRoomParams(plan, 'cafe-kitchen', lv, pin))]
      : a.tag === 'wc' ? [planEdit(`Add a ${label} near ${side}`, `the ${group.length} ${noun} drop to about the floor average (estimated)`, 'add-room', addRoomParams(plan, 'wc', lv, pin))]
      : [manual(`Add a ${label} near ${side}`, `the ${group.length} ${noun} drop to about the floor average (estimated)`)];
    out.push(base({ id: `amenity-${a.tag}`, kind: 'amenity', findings: [fFar?.id, fLvl?.id].filter((x): x is string => !!x), title,
      tag: mode === 'other' ? `${cap(label)}s` : `Far from ${a.tag === 'wc' ? 'WC' : label}`, short: mode === 'other' ? `most ${noun} are far from a ${label}` : `${zone} ${/ and /.test(zone) ? 'are' : 'is'} far from the ${label}${a.tag === 'wc' ? 's' : ''}`,
      where: `${group.length} of ${rowsA.length} ${noun} (shaded) · ${a.rooms.length} ${plural(a.rooms.length, label, `${label}s`)}${seatsHere ? `, ${seatsHere} seats` : ''}`,
      why, people: group.length, perPerson_s: dt, score: dt * group.length, code: false,
      rankBasis: `${fx(walks, 1)} one-way walks a day: ${rate.source}`,
      bench: mode === 'other'
        ? [`${other!.name}: ${fx(oa!.s.mean, 1)} s average, ${fx(omax)} s worst`, `This plan: ${fx(a.s.mean, 1)} s average, ${fx(Math.max(...rowsA.map((r) => r.trip!.s)))} s worst`]
        : [`Floor average: ${fx(a.s.mean)} s`, ...(oa ? [`${other!.name}: ${fx(oa.s.mean)} s average, far tenth ${fx(oa.s.p90)} s`] : [])],
      moves, confidence: findingConfidence({ id: fFar?.id ?? fLvl?.id ?? `amenity-far-${a.tag}` }, m), seeds: EXACT, level: lv, pin,
      rooms: a.rooms.map((id) => ({ id, role: 'amenity' as const })), desks: group.map((r) => ({ level: r.level, point: r.point })), rowKeys: [key, `amenity_${a.tag}_p90_s`] }));
  }

  // (4) The café: over its seats at the peak, and / or people held in a crowd inside it.
  const cafe = simulated ? cafeOf(m) : null;
  if (cafe) {
    const fCrowd = fs.find((x) => x.id === `crowd-${cafe.room}`), fHeld = fs.find((x) => x.id === `held-${cafe.room}`);
    if (fCrowd || fHeld) {
      const over = !!fCrowd, L = cafe.held?.stat.mean ?? 0, name = nameOf(plan, cafe.room);
      const known = L > 0 && Number.isFinite(arrived) && arrived > 0;
      const people = known ? arrived : Math.ceil(cafe.peak.mean - cafe.seats), per = known ? L / arrived : null;
      const curve = input.cafeCurve?.curve.length ? input.cafeCurve : null, span = curve ? occupancySpan(curve.curve, cafe.seats, cfg) : null;
      const oc = om ? cafeOf(om) : null, conf = findingConfidence(fCrowd ?? fHeld!, m);
      const m2seat = cafe.area / cafe.seats, add = Math.max(0, Math.ceil(cafe.peak.mean) - cafe.seats);
      out.push(base({ id: `cafe-${cafe.room}`, kind: 'cafe', findings: [fCrowd?.id, fHeld?.id].filter((x): x is string => !!x),
        title: over ? `The ${name} is too small for this headcount at its peak` : `The ${name} has seats to spare, yet people still stop in it`,
        tag: name, short: over ? `the ${name} is too small for ${fx(arrived)} people` : `people stop in the ${name}`,
        where: `${name}, ${placeWords(plan, cafe.level, cafe.point)} · ${cafe.seats} seats in ${fx(cafe.area)} m²`,
        why: over
          ? `At the peak **${fx(cafe.peak.mean)} people** are in a room with **${cafe.seats} seats**${span ? `, roughly **${span[0]}–${span[1]}**` : ''}. Where it is full, people stop and wait: about **${fx(L / 60)} person-minutes a day** on this floor${known ? `, ${fx(per!)} s for each of the ${fx(arrived)} people who come in` : ''}.`
          : `Seat count is not the issue (peak ${fx(cafe.peak.mean)} people for ${cafe.seats} seats). People are still held inside the room: **${fx(L / 60)} person-minutes a day**${known ? `, ${fx(per!)} s per person` : ''} — a layout issue around the counter and entry, not a size one.`,
        people, perPerson_s: per, score: per !== null ? per * people : null, code: false,
        rankBasis: per !== null ? 'held-in-a-crowd time in the room ÷ people who arrived' : 'people without a seat at the peak; time lost not quantified',
        bench: [...(oc ? [`${other!.name}: ${fx(oc.peak.mean)} people for ${oc.seats} seats (${pctOf(oc.ratio)})`] : []), `This plan: ${pctOf(cafe.ratio)} of seats`, 'Aim: peak ≤ seats'],
        moves: over
          ? [(statedSeats(plan, cafe.room) ? planEdit : manual)(`Grow the ${name} to about ${Math.ceil(cafe.peak.mean)} seats`, `+${add} seats, ≈ +${fx(add * m2seat)} m² at the drawn ${fx(m2seat, 1)} m² per seat; peak ≈ seats (estimated)`, 'grow-room', { room: cafe.room, N: Math.ceil(cafe.peak.mean) }),
            planEdit(`Add a second coffee point near ${placeWords(plan, cafe.level, farthestFrom(m, cafe.point))}`, `splits the peak across two rooms; the far ${noun} walk less (estimated)`, 'add-room', addRoomParams(plan, 'cafe-kitchen', cafe.level, farthestFrom(m, cafe.point))),
            planEdit('Keep a clear 1.5–1.8 m walkway past the counter', 'cuts the stop-and-wait time, not the seat shortfall (estimated)', 'clear-walkway', { room: cafe.room, width: 1.6, route: walkwayRoute(m, cafe.room) })]
          : [planEdit('Keep a clear 1.5–1.8 m path from the door past the counter', 'cuts the stop-and-wait time (estimated)', 'clear-walkway', { room: cafe.room, width: 1.6, route: walkwayRoute(m, cafe.room) })],
        confidence: conf, level: cafe.level, pin: cafe.point, rooms: [{ id: cafe.room, role: 'selected' }], desks: [], ...(curve ? { chart: { room: cafe.room, seats: cafe.seats, curve: curve.curve, seeds: curve.seeds } } : {}),
        rowKeys: ['cafe_peak_per_seat', 'held_cafe_ps__per_arrived_person'] }));
    }
  }

  // (5) Held in a crowd in other rooms (through-routes): WC / reception are artefacts (already filtered out).
  for (const f of fs.filter((x) => x.id.startsWith('held-') && x.id !== `held-${cafe?.room}`)) {
    const z = (m.held ?? []).find((h) => `held-${h.room}` === f.id);
    if (!z || !z.room) continue;
    const room = roomById(plan, z.room)!, name = displayName(room), per = z.perPerson.mean, worst = m.held?.[0]?.room === z.room;
    const work = ['open-plan', 'cellular', 'workspace'].includes(room.tag);
    const next = (m.held ?? []).find((h) => h.room && h.room !== z.room && !['wc', 'reception'].includes(roomById(plan, h.room)?.tag ?? ''));
    const oz = om ? (om.held ?? []).find((h) => h.room === z.room) : undefined;
    const seg = longAxisSegment(room.polygon, 3.2);
    out.push(base({ id: f.id, kind: 'held', findings: [f.id],
      title: work ? `The ${name} works as a through-route, and people get held up in it` : `People get held up in the ${name}`,
      tag: name, short: `people get held up in the ${name}`,
      where: `${name}${openOnto(plan, room.id) ? ` · ${openOnto(plan, room.id)} rooms and corridors open straight onto it` : ''}`,
      why: `${work ? 'People going to the rooms beyond walk through the desks. ' : ''}Where it is full they stop: **${fx(z.stat.mean / 60)} person-minutes a day**, about **${fx(per)} s** for each person who comes in${worst ? ' — the most of any room on this floor' : ''}.`,
      ...(Number.isFinite(arrived) && arrived > 0 && Number.isFinite(per) ? { people: arrived, perPerson_s: per, score: per * arrived } : { people: 0, perPerson_s: null, score: null }), code: false, rankBasis: 'held-in-a-crowd time in the room ÷ people who arrived',
      bench: [...(om ? [oz ? `${other!.name}, same room: ${fx(oz.perPerson.mean, 1)} s per person` : `${other!.name}: no hold-up in this room`] : []), ...(next ? [`Next room here: ${next.name}, ${fx(next.perPerson.mean)} s per person`] : [])],
      moves: [
        { title: 'Screen the seated people from the walkway with 1.5 m screens', effect: 'separates through-traffic from the desks; What-if shows who stays in view and, once simulated, the walk (estimated)',
          action: { kind: 'element', preset: 'screen', level: room.level, segment: seg, note: `A 1.5 m screen is placed along the middle of the ${name}: drag it to where the walkway meets the desks.` } },
        planEdit('Keep a clear 1.5–1.8 m walkway through the room', 'through-traffic stops clashing with seated people (estimated)', 'clear-walkway', { room: room.id, width: 1.6, route: walkwayRoute(m, room.id) }),
        newPlan('Or add a corridor in front of the rooms that open onto it', 'removes the crossing; costs floor area (estimated)'),
      ],
      confidence: findingConfidence(f, m), level: room.level, pin: centroid(room.polygon), rooms: [{ id: room.id, role: 'selected' }], desks: [],
      rowKeys: [worst ? 'held_worst_ps__per_arrived_person' : 'held_total_ps__per_arrived_person'] }));
  }

  // (6) Queues at doors, stairs and service points (a lift bank is a lift-spec matter: header / works).
  const els = new Map(designElements(m).map((e) => [e.id, e]));
  for (const f of fs.filter((x) => x.q === 2 && x.element && els.has(x.element) && els.get(x.element)!.kind !== 'lift')) {
    const e = els.get(f.element!)!, waits = e.members.reduce((s, x) => s + x.waits.mean, 0), per = waits > 0 ? e.delay.mean / waits : 0, w = e.members[0].width_m;
    const isWorst = designElements(m)[0]?.id === e.id;
    out.push(base({ id: `queue-${e.id}`, kind: 'queue', findings: [f.id], title: `People queue at the ${e.name}`, tag: e.name, short: `people queue at the ${e.name}`,
      where: `${e.name}${w ? ` · ${fx(w, 1)} m clear` : ''}`,
      why: `**${fx(waits)} people a day** wait here, **${fx(per, 1)} s** each${Number.isFinite(e.worst_queue_t) ? `; the longest queue is ${fx(e.worst_queue)} at ${clockOf(cfg, e.worst_queue_t)}` : ''}.`,
      people: waits, perPerson_s: per, score: e.delay.mean, code: false, rankBasis: 'queueing time ÷ people who waited',
      bench: [...(w ? [`A ${fx(w, 1)} m door passes ${fx(w * T.door_rate.value, 1)} people a second`] : []), ...(om ? [(() => { const oe = designElements(om).find((x) => x.id === e.id); return oe ? `${other!.name}: ${fx(oe.delay.mean / 60)} person-minutes a day here` : `${other!.name}: no queue here`; })()] : [])],
      moves: e.kind === 'door' ? [planEdit(`Widen the door${w ? ` to about ${fx(w + 0.3, 1)} m` : ''}, or add a second opening`, 'the queue clears faster (estimated)', 'widen-door', { door: e.members[0].id, by: 0.3 })]
        : e.kind === 'stair' ? [newPlan('Widen the stair or add a second one', 'shorter waits at the stair (estimated)')]
        : [(() => { const sp = servicePointParams(plan, e.members[0].id); return sp ? planEdit('Add a second service point', 'halves the queue at the busiest time (estimated)', 'add-service-point', sp) : manual('Add a second service point', 'halves the queue at the busiest time (estimated)'); })()],
      confidence: findingConfidence(f, m), level: e.level, pin: e.point, rooms: f.rooms?.length ? [{ id: f.rooms[0], role: 'selected' }] : [], desks: [],
      rowKeys: isWorst ? ['queue_delay_worst_ps__per_arrived_person'] : [] }));
  }

  // (7) Seated rooms over their places at the peak (not the café; one-place rooms are visits, already a model note).
  const crowd = fs.filter((x) => x.id.startsWith('crowd-') && x.id !== `crowd-${cafe?.room}` && x.id !== 'crowd-one-place');
  if (crowd.length) {
    const items = crowd.map((f) => { const c = m.crowd.find((k) => `crowd-${k.room}` === f.id)!; return { f, c, places: f.limit ?? c.capacity, extra: (f.value ?? c.peak.mean) - (f.limit ?? c.capacity) }; }).filter((x) => x.c);
    const extra = items.reduce((s, x) => s + Math.max(0, x.extra), 0), people = Math.ceil(extra - 1e-9);
    const tags = [...new Set(items.map((x) => x.c.tag))], dwell = tags.length === 1 ? (cfg.parameters.dwell_per_visit as Record<string, number>)[tags[0]] : undefined;
    const per = dwell !== undefined ? dwell : null, ro = m.metrics.rooms_over_capacity?.mean, oro = om?.metrics.rooms_over_capacity?.mean;
    const kind = tags.length === 1 ? amenityLabel(tags[0]) : 'seated room';
    const first = items[0].c, rp = roomById(plan, first.room)!;
    out.push(base({ id: 'rooms-over', kind: 'rooms', findings: items.map((x) => x.f.id),
      title: items.length === 1 ? `The ${nameOf(plan, first.room)} holds more people than places at peak` : `${items.length} ${kind}s hold more people than places at peak`,
      tag: items.length === 1 ? nameOf(plan, first.room) : `${cap(kind)}s`, short: `${items.length} ${plural(items.length, kind, `${kind}s`)} overflow at peak`,
      where: items.map((x) => `${nameOf(plan, x.c.room)}: ${fx(x.c.peak.mean, 1)} people, ${x.places} places`).join(' · '),
      why: `At their busiest these rooms hold more people than places — colleagues and visitors joining.${ro !== undefined ? ` On average **${fx(ro, 1)} seated rooms** go over their places at peak${oro !== undefined ? `, against ${fx(oro, 1)} in ${other!.name}` : ''}.` : ''}`,
      people, perPerson_s: per, score: per !== null ? per * people : null, code: false,
      rankBasis: per !== null ? `extra people at the peak × ${fx(per / 60)} min a visit (run config)` : 'extra people at the peak; time lost not quantified',
      bench: ['Places as drawn', ...(oro !== undefined ? [`${other!.name}: ${fx(oro, 1)} rooms over at peak`] : [])],
      moves: [manual('Add 2–3 touch-down places next to each room', 'the peak fits the places (estimated)'), (() => {
        const title = items.length > 1 ? 'Merge two of the small rooms into one' : 'Enlarge the room', effect = 'one larger room absorbs the peak (estimated)';
        if (items.length > 1) { const pair = mergePair(plan, items.map((x) => x.c.room)); return pair ? planEdit(title, effect, 'merge-rooms', { rooms: pair }) : manual(title, effect); }
        return statedSeats(plan, first.room) ? planEdit(title, effect, 'grow-room', { room: first.room, N: Math.ceil(first.peak.mean) }) : manual(title, effect);
      })()],
      confidence: findingConfidence(items[0].f, m), level: rp.level, pin: centroid(rp.polygon), rooms: items.map((x) => ({ id: x.c.room, role: 'selected' as const })), desks: [], rowKeys: ['rooms_over_capacity'] }));
  }

  const ranked = rankProblems(out);
  return { capacity: capacityOf(m), problems: ranked, works: worksOf(m, ranked, eg), seeds, simulated };
}

/** The desk farthest from a point (a second coffee point goes toward it). */
function farthestFrom(m: DesignModel, p: Pt): Pt {
  const rows = m.static.core.rows;
  return rows.reduce((b, r) => (Math.hypot(r.point[0] - p[0], r.point[1] - p[1]) > Math.hypot(b[0] - p[0], b[1] - p[1]) ? r.point : b), rows[0]?.point ?? p);
}

export function capacityOf(m: DesignModel): Capacity {
  const desks = m.people.desks, nia = m.people.nia_m2;
  return { desks, nia_m2: nia, m2PerDesk: desks ? nia / desks : NaN, noun: deskWord(m) };
}

/** What already works: the checks with no problem card, in plain words. */
export function worksOf(m: DesignModel, ps: readonly Problem[], eg = egressOf(m)): Works[] {
  const out: Works[] = [], has = (k: ProblemKind, id?: string) => ps.some((p) => p.kind === k && (!id || p.id === id));
  if (eg && !eg.over.length) out.push({ head: 'Exits within code', detail: `farthest ${oneDesk(m)} ${fx(eg.max, 1)} m to an exit stair (limit ${eg.limit} m sprinklered, ${eg.limit40} m not)` });
  const lw = m.metrics.lift_wait_mean_s;
  if (lw && Number.isFinite(lw.mean)) {
    const interval = liftInterval(m.config, m.plan), thr = T.lift_wait_interval.value * interval;
    if (lw.mean <= thr) out.push({ head: `Lift wait ${fx(lw.mean)} s`, detail: `on average (target up to ${fx(thr)} s at a ${fx(interval)} s interval)` });
  }
  const bank = designElements(m).find((e) => e.kind === 'lift' && e.delay.mean > 0), arr = arrivedOf(m);
  if (bank && arr > 0) out.push({ head: `Lift queue ${fx(bank.delay.mean / arr)} s a day per person`, detail: `at the ${bank.name}: set by the lift specification (cars, interval), not by the plan` });
  const cs = m.static.core.rows.filter((r) => r.core).map((r) => r.core!.s);
  if (cs.length && !has('core')) out.push({ head: `Stair or lift ${fx(mean(cs))} s away`, detail: 'on average' });
  for (const a of m.static.amenity) if (!has('amenity', `amenity-${a.tag}`) && Number.isFinite(a.s.mean)) out.push({ head: `${cap(amenityLabel(a.tag))} ${fx(a.s.mean)} s away`, detail: `on average; the far tenth ${fx(a.s.p90)} s` });
  if (m.cafe && !has('cafe')) out.push({ head: `${displayName(roomById(m.plan, m.cafe.room))} seats`, detail: `peak ${pctOf(mean(m.cafe.perSeed))} of seats` });
  const ro = m.metrics.rooms_over_capacity;
  if (ro && !has('rooms')) out.push({ head: 'Seated rooms fit', detail: `${fx(ro.mean, 1)} seated rooms over their places at peak` });
  if (m.n > 0 && !has('queue')) out.push({ head: 'No queues at doors or stairs', detail: 'under the 30 person-seconds a day that flag one' });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Occupancy curve (café chart)

export interface CurvePoint { t_s: number; n: number }
/** Mean people in `rooms` per snapshot over seeds (by snapshot index; seeds share the snapshot times). */
export function occupancyCurve(perSeed: readonly (readonly { t_s: number; per_space: Record<string, number> }[])[], rooms: readonly string[]): CurvePoint[] {
  const seeds = perSeed.filter((s) => s.length);
  if (!seeds.length) return [];
  const len = Math.min(...seeds.map((s) => s.length));
  return Array.from({ length: len }, (_, i) => ({ t_s: seeds[0][i].t_s, n: mean(seeds.map((s) => rooms.reduce((a, id) => a + (s[i].per_space[id] ?? 0), 0))) }));
}
/** The clock span where the curve is at or over `seats` (rounded to 5 min, half a snapshot either side), or null. */
export function occupancySpan(curve: readonly CurvePoint[], seats: number, config: RunConfig): [string, string] | null {
  const over = curve.filter((c) => c.n >= seats);
  if (!over.length) return null;
  const half = curve.length > 1 ? (curve[1].t_s - curve[0].t_s) / 2 : 0, r5 = (t: number) => Math.round(t / 300) * 300;
  return [clockOf(config, r5(over[0].t_s - half)), clockOf(config, r5(over[over.length - 1].t_s + half))];
}

// ---------------------------------------------------------------------------------------------------------------------
// A/B header

export interface TradeOff { topic: string; costs: string; lever: string; confidence: Confidence; robust: Problem['robust']; word: ConfWord; key: string }
export interface Header {
  capacity: string;
  recommendation: string;
  /** "High — desks, area and walking distances, measured on the drawing". */
  levels: { word: ConfWord; text: string }[];
  trades: TradeOff[];
}

const TOPICS: { match: (k: string) => boolean; topic: (k: string) => string }[] = [
  { match: (k) => k === 'cafe_peak_per_seat' || k === 'held_cafe_ps__per_arrived_person', topic: () => 'Café / kitchen' },
  { match: (k) => /^amenity_.+_mean_s$/.test(k), topic: (k) => `${cap(amenityLabel(k.replace(/^amenity_|_mean_s$/g, '')))}s` },
  { match: (k) => k === 'core_walk_mean_s' || k === 'core_walk_p90_s', topic: () => 'Stairs and lifts' },
  { match: (k) => k === 'held_total_ps__per_arrived_person' || k === 'held_worst_ps__per_arrived_person', topic: () => 'Held in a crowd' },
  { match: (k) => k === 'queue_delay_worst_ps__per_arrived_person' || k === 'queue_delay_total_ps__per_arrived_person', topic: () => 'Queues' },
  { match: (k) => k === 'rooms_over_capacity', topic: () => 'Rooms over capacity' },
  { match: (k) => k === 'egress_max_m', topic: () => 'Exit distance' },
];
const topicOf = (k: string) => TOPICS.find((t) => t.match(k))?.topic(k) ?? null;

/** Row value in plain words ("13.4 s", "142 %", "1.2 rooms"). */
function rowValue(r: Row, side: 'a' | 'b'): string {
  const s = side === 'a' ? r.sa : r.sb;
  if (!s || !Number.isFinite(s.mean)) return '–';
  const v = s.mean * (r.def.scale ?? 1);
  if (r.def.unit === '%') return `${fx(v)} %`;
  if (r.unit === 's' || /^s /.test(r.unit)) return `${fx(v, v < 10 ? 1 : 0)} s`;
  if (r.unit === 'm') return `${fx(v, 1)} m`;
  return `${fx(v, 1)} ${r.unit}`;
}

/**
 * The A/B header from the shown plan's side: capacity line, a 1–2 sentence recommendation, up to three material
 * trade-offs. `rows` = scorecardRows(other, this) (this plan is "B"); `ps` this plan's ranked problems.
 */
export function abHeader(self: Side & { diag: Diagnosis }, other: Side & { diag: Diagnosis }, rows: readonly Row[], robust?: ReadonlyMap<string, RowRobustness> | null): Header {
  const a = self.diag.capacity, b = other.diag.capacity, n = self.model.people.desks ? a.desks / Math.max(1, b.desks) : NaN;
  const samePlate = Math.abs(a.nia_m2 - b.nia_m2) <= 0.03 * Math.max(a.nia_m2, b.nia_m2);
  const plate = samePlate ? 'on the same plate' : `on ${fx(a.nia_m2)} vs ${fx(b.nia_m2)} m²`;
  const per = `${fx(a.m2PerDesk, 1)} vs ${fx(b.m2PerDesk, 1)} m² per ${a.noun === 'units' ? 'unit' : 'desk'}`;
  const capacity = n >= 1.05 ? `${self.name} fits ${fx(n, 1)}× the ${a.noun} ${plate} — ${a.desks} vs ${b.desks}, ${per}.`
    : n <= 0.95 ? `${self.name} gives each ${a.noun === 'units' ? 'unit' : 'desk'} ${fx(a.m2PerDesk / b.m2PerDesk, 1)}× the floor area ${plate} — ${per}, ${a.desks} vs ${b.desks} ${a.noun}.`
    : `Both fit about the same ${a.noun} ${plate} — ${a.desks} vs ${b.desks}, ${per}.`;
  // Trade-offs: material rows with a verdict, the topics of this plan's ranked problems first, then the largest differences.
  const verdictRows = rows.filter((r) => { const v = rowVerdict(r); return (v === 'better' || v === 'worse') && topicOf(r.key); });
  const order = (r: Row) => { const i = self.diag.problems.findIndex((p) => p.rowKeys.includes(r.key)); return i < 0 ? 100 + Math.round(100 * (1 - sizeOf(r))) : i; };
  const trades: TradeOff[] = [], seen = new Set<string>();
  for (const r of [...verdictRows].sort((x, y) => order(x) - order(y))) {
    const topic = topicOf(r.key)!;
    if (seen.has(topic) || trades.length >= 3) continue;
    seen.add(topic);
    const worse = rowVerdict(r) === 'worse', p = self.diag.problems.find((x) => x.rowKeys.includes(r.key));
    const c = rowConfidence(r, other.model, self.model) ?? metricConfidence(r.key)!;
    const rb = robustOf([r.key], robust);
    const label = r.perPerson === 'arrived' ? `${r.def.label.replace(/ \(.*\)$/, '').toLowerCase()} per person` : r.def.label.replace(/ \(.*\)$/, '').toLowerCase();
    trades.push({ key: r.key, topic, confidence: c, robust: rb, word: confWord(c.cls, rb),
      costs: `${worse ? `${self.name} is worse` : `${self.name} is better`} on ${label}: ${rowValue(r, 'b')} vs ${rowValue(r, 'a')} in ${other.name}.${p && worse ? ` ${p.short[0].toUpperCase()}${p.short.slice(1)}.` : ''}`,
      lever: worse ? (p?.moves[0]?.title ?? 'See the problem cards') : 'Keep it' });
  }
  const top = self.diag.problems.filter((p) => !p.code).slice(0, 2).map((p) => p.short);
  const code = self.diag.problems.find((p) => p.code);
  const fineBoth = [self.diag.works.some((w) => w.head === 'Exits within code') && other.diag.works.some((w) => w.head === 'Exits within code') ? 'code egress' : '',
    self.diag.works.some((w) => w.head.startsWith('Lift wait')) && other.diag.works.some((w) => w.head.startsWith('Lift wait')) ? 'lift waits' : ''].filter(Boolean);
  const better = trades.filter((t) => t.costs.includes('is better')).map((t) => t.topic.toLowerCase());
  const fix = top.length ? `fix ${top.length === 1 ? 'one thing' : 'two things'} first: ${top.join(', and ')}` : 'no problem card stands out';
  const andL = (xs: string[]) => (xs.length <= 1 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const rec = code ? `${self.name} fails the code exit distance: ${code.short}. Fix that before anything else.`
    : n >= 1.05 ? `Choose ${self.name} if headcount is the brief, but ${fix}.`
    : n <= 0.95 ? `Choose ${self.name} if ${andL(['space per person', ...better])} matter more than headcount${top.length ? `; ${fix}` : ''}.`
    : `${top.length ? `On ${self.name}, ${fix}.` : `${self.name} shows no ranked problem.`}`;
  const tail = fineBoth.length ? ` ${cap(fineBoth.join(' and '))} ${fineBoth.length > 1 ? 'are' : 'is'} fine in both.` : '';
  const levels: Header['levels'] = [{ word: 'High', text: `${a.noun}, area and walking distances — measured on the drawing` }];
  for (const t of trades) if (t.word && t.word !== 'High') levels.push({ word: t.word, text: `${t.topic.toLowerCase()} — ${t.confidence.cls === 'assumption' ? 'rests on modelling assumptions' : 'simulated behaviour'}${t.robust ? `, ${t.robust.text}` : ''}` });
  return { capacity, recommendation: rec + tail, levels, trades };
}
/** Size of a row's difference, 0 … 1 (as the scorecard summary ranks rows). */
function sizeOf(r: Row): number {
  const A = r.sa?.mean ?? NaN, B = r.sb?.mean ?? NaN, mx = Math.max(Math.abs(A), Math.abs(B));
  if (!Number.isFinite(A) || !Number.isFinite(B)) return 0;
  return r.def.unit === '%' ? Math.min(1, Math.abs(B - A)) : mx > 0 ? Math.abs(B - A) / mx : 0;
}

/** Header of a plan without a partner: its capacity and its top issue. */
export function singleHeader(name: string, d: Diagnosis): Header {
  const c = d.capacity, top = d.problems[0];
  return { capacity: `${name}: ${c.desks} ${c.noun} · ${fx(c.m2PerDesk, 1)} m² per ${c.noun === 'units' ? 'unit' : 'desk'} · ${fx(c.nia_m2)} m² net.`,
    recommendation: top ? `Top issue: ${top.title.replace(/^./, (x) => x.toLowerCase())}. ${d.problems.length} ${plural(d.problems.length, 'problem')} ranked below; ${d.works.length} ${plural(d.works.length, 'check')} already work.` : `No ranked problem; ${d.works.length} ${plural(d.works.length, 'check')} already work.`,
    levels: [], trades: [] };
}

/** Assumptions a card rests on, in short words ("where lunch is eaten; shape of the café urge"). */
export const assumptionsOf = (c: Confidence) => assumeText(c);
/** Material helper re-export for the page (≈ same band). */
export { material };

// ---------------------------------------------------------------------------------------------------------------------
// Plan pins and highlight (the canvas reuses the finding pins and a diagnosis layer)

/** Problems as finding-shaped pins: "1 Coffee Bar" heads, framed on their desks. */
export function problemPins(ps: readonly Problem[]): Finding[] {
  return ps.map((p) => ({ id: p.id, q: 1, severity: 0, text: p.title, number: '', certainty: 'note', lever: '', thresholds: [], evidence: '', rank: p.rank,
    pin: { level: p.level, point: p.pin }, rooms: p.rooms.map((r) => r.id), pinText: `${p.rank} ${p.tag}`, extent: p.desks.map((d) => d.point) }));
}
/** The selected problem's rooms and desks for the plan layer. */
export const highlightOf = (p: Problem | undefined) => (p ? { rooms: p.rooms, desks: p.desks } : null);
