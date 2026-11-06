// Ranked plain-language findings (P6 rework): one sentence + number + uncertainty + location pin + design lever each.
// Every rule names the thresholds it uses (thresholds.ts: a spec band or A). Severity = how far past its threshold the
// number is (1 = at the threshold); findings are ranked by severity, informational notes (severity < 1) last.
// P6 visual review round 5: one worst element (a lift bank counts as one, R5-FIX1); model notes (artefact chips) after
// every real finding, so pin Qn-1 is always the finding the Answer quotes; the Answer is "Found … → Change …" (R5-FIX2).
import { centroid, isExit, type Plan, type Pt, type RunConfig, LIBRARY } from '@behavior-sim/sim-core';
import { fmt, fmtNum, formatMeanCI } from '../../charts/format';
import { amenityLabel, CHIP_PITCH, designElements, PER_PH, heldZones, isWc, QUESTIONS, seatedTag, seatsOf, worstElement, type DesignElement, type DesignModel, type Question } from './model';
import { statOf, type Stat } from './stats';
import { liftInterval, material, Q4_INTERIM, Q4_VERDICT_BASIS, THRESHOLDS as T, type ThresholdKey } from './thresholds';
import { carName, displayName, levelName, planSide, roomList, roomName, withType } from '../names';

// The lift-bank grouping lives with the element model (R5-FIX1); re-exported for the plan layers.
export { GROUP_M, linkGroups, shortId, bankName } from './model';

export interface Pin { level: string; point: Pt }
export interface Finding {
  id: string; q: Question; severity: number;
  /** One plain sentence with the number in it. */
  text: string;
  /** The headline number with its uncertainty ("48 ± 3 s", "16 s (geometry)"). */
  number: string;
  /** 'clear' (CI clears the threshold), 'within noise' (CI straddles it), 'geometry' (exact), 'single seed', 'note'. */
  certainty: 'clear' | 'within noise' | 'geometry' | 'single seed' | 'note' | 'model flag';
  pin?: Pin;
  lever: string;
  thresholds: ThresholdKey[];
  /** Evidence section id in the evidence drawer. */
  evidence: string;
  /** A merged card (one lift bank, …): the member findings, shown under an expand control. */
  members?: Finding[];
  /** Rank in the full list over all questions (1 = most severe), assigned after sorting. */
  rank?: number;
  /** Points the finding covers (flagged desks, member elements): the plan frames pin + extent (R2F7a). */
  extent?: Pt[];
  /** Amenity tag of a Q3 finding (the Q3 sub-tab follows the selected card, R2F7c). */
  tag?: string;
  /** Number within its question (1 = most severe of that question, R4-FIX2b): pins and cards read "Q1-2". */
  qn?: number;
  /** A model artefact or assumption, not a result of the plan (WC fallback spot, a capacity-1 room, the lift wait model,
   *  a utilisation flag): never the Answer line (R4-FIX2a), listed after every real finding under "Model notes" with its
   *  lever hidden (R5-FIX1c). */
  artefact?: string;
  /** "How computed" detail moved out of the sentence (model notes; R4-FIX2d). */
  how?: string;
  /** The Answer's "Found" clause for this finding (R5-FIX2): one fact with the card's own number and plain names. */
  found?: string;
  /** Q2: the design element the card is about (`DesignElement.id`, a lift bank "bank:…"), R5-FIX1. */
  element?: string;
  /** Rooms the finding names (labelled on the plan whatever the collision pass says, R5-FIX7). */
  rooms?: string[];
  /** Materiality (owner decision 2026-10-20, item 2): the number, the limit it passed and the kind of band to apply. A
   *  finding past its limit by less than 1 s or 5 % (shares: 2 percentage points) reads "≈ at the limit": no lever. */
  value?: number; limit?: number; mkind?: 'seconds' | 'share' | 'other';
  immaterial?: boolean;
  /** Why the card carries no lever (materiality, or no code limit exceeded for a Q1 core rule, item 8). */
  noLever?: string;
  /** Q1 egress (item 8): desks over the code limit, ringed on the plan. */
  ring?: Pt[];
  /** Pin text instead of "Q1-2" / "#9" (Plan diagnosis pins: "1 Coffee Bar"). */
  pinText?: string;
}

/** "Q1-2" on a question tab, "#9" when all questions are listed by rank (R4-FIX2b). */
export const pinLabel = (f: Pick<Finding, 'q' | 'qn' | 'rank'>, byQuestion: boolean) => (byQuestion ? `Q${f.q}-${f.qn ?? '–'}` : `#${f.rank ?? '–'}`);
/** Join plain items with commas and a final "and" ("A", "A and B", "A, B and C"). */
export const andList = (xs: readonly string[]) => (xs.length <= 1 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

const s1 = (v: number) => fmt(v, 1);
const pct = (v: number) => `${fmt(100 * v, 0)} %`;
/** Person-seconds in first-read text (R5-FIX9: never "p·s"). */
export const PS = 'person-seconds';

/** Which side of the plate a point lies on, in plain words (R2F10d): "east end of the east wing", "north side of the
 *  plate". The drawing's +x is read as east and +y as north (true north is not set in contract 1; the plan's own room
 *  names use the same words). The wing comes from the zone in the name of the room at the point, when it has one. */
export function sideOf(plan: Plan, level: string, p: Pt): string {
  const pts = plan.rooms.filter((r) => r.level === level).flatMap((r) => r.polygon);
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const w = Math.max(...xs) - Math.min(...xs) || 1, h = Math.max(...ys) - Math.min(...ys) || 1;
  const side = planSide((p[0] - cx) / w, (p[1] - cy) / h);
  if (side === 'middle of the plate') return side;
  const room = plan.rooms.find((r) => r.level === level && pointIn(r.polygon, p));
  const wing = /\(([^)]*\bwing)\b[^)]*\)/i.exec(room?.label ?? '')?.[1];
  return `${side} of the ${wing ?? 'plate'}`;
}

/** Pin of a group of desks: their centroid when it lies in one of their rooms, else the flagged desk nearest to it, so
 *  the pin sits on the desks and not on a corridor between two wings (R2F7a). */
function deskPin(plan: Plan, level: string, rows: { point: Pt; room?: string }[]): Pt {
  const c = meanPt(rows.map((r) => r.point));
  const rooms = new Set(rows.map((r) => r.room ?? plan.rooms.find((x) => x.level === level && pointIn(x.polygon, r.point))?.id));
  if (plan.rooms.some((r) => r.level === level && rooms.has(r.id) && pointIn(r.polygon, c))) return c;
  return rows.reduce((b, r) => (Math.hypot(r.point[0] - c[0], r.point[1] - c[1]) < Math.hypot(b[0] - c[0], b[1] - c[1]) ? r.point : b), rows[0].point);
}

const meanPt = (ps: Pt[]): Pt => [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length];
const roomNames = (plan: Plan, ids: string[]) => roomList(plan, ids);
const worstTenth = <T,>(rows: T[], key: (r: T) => number) => [...rows].sort((a, b) => key(b) - key(a)).slice(0, Math.max(1, Math.ceil(rows.length / 10)));
const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];

/** Certainty of "value is above threshold" from a multi-seed Stat. */
function above(s: Stat, threshold: number): Finding['certainty'] {
  if (s.exact) return 'geometry';
  if (s.n < 2) return 'single seed';
  return s.mean - s.ci > threshold ? 'clear' : 'within noise';
}

export function perRun(config: RunConfig): string {
  const d = config.run.duration_s ?? 0;
  return d >= 8 * 3600 ? 'per day' : 'per run';
}
/** "a day" / "a run" (R5-FIX3 popovers). */
export const aRun = (config: RunConfig) => (perRun(config) === 'per day' ? 'a day' : 'a run');

export function clockOf(config: RunConfig, t_s: number): string {
  const s = config.scenario.window.start_s + t_s, h = Math.floor(s / 3600) % 24, m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** What an anchor is called in sentences: units on a residential floor, desks otherwise. */
/** "1 desk", "3 desks" (UX loop 1, R6f). */
export const nounN = (n: number, noun: string) => (n === 1 ? noun.replace(/s$/, '') : noun);
/** The anchor nouns of a programme entry (library `judge.nouns`; owner 2026-10-22, D1–D10, step 2, §11.5). */
const nounsOf = (entry: 'office' | 'residential') => LIBRARY.entries.find((e) => e.id === entry)!.judge.nouns;
/**
 * Plural anchor noun of a plan: units only when every anchor is a unit (today's rule), "desks and units" when its anchors
 * belong to two entries (office desks and residential units; A, §11.5), else desks — words from the library entries.
 */
export const anchorNoun = (m: DesignModel): string => {
  const off = nounsOf('office'), res = nounsOf('residential'), as = m.static.anchors;
  if (as.length && as.every((a) => a.kind === 'unit-door')) return res.anchors;
  const tagOf = (id: string) => m.plan.rooms.find((r) => r.id === id)?.tag;
  if (as.some((a) => tagOf(a.room) === 'unit') && as.some((a) => tagOf(a.room) === 'open-plan' || tagOf(a.room) === 'cellular')) return `${off.anchors} and ${res.anchors}`;
  return off.anchors;
};
/** Singular of an anchor noun ("desk", "unit", "desk or unit"). */
export const anchorOne = (noun: string): string => {
  const off = nounsOf('office'), res = nounsOf('residential');
  return noun === res.anchors ? res.anchor : noun === off.anchors ? off.anchor : `${off.anchor} or ${res.anchor}`;
};

/** The room a door element serves (its non-circulation side), for the label priority. */
const doorRoom = (plan: Plan, id: string) => { const d = plan.doors.find((x) => x.id === id); const rs = d?.rooms.map((r) => plan.rooms.find((x) => x.id === r)); return (rs?.find((r) => r && !r.is_circulation) ?? rs?.[0])?.id; };

/** Lever of a Q2 element. */
function elementLever(e: DesignElement): string {
  const e0 = e.members[0];
  if (e.kind === 'door') return `Widen it${e0.width_m ? ` (a ${s1(e0.width_m)} m door passes ${s1(e0.width_m * T.door_rate.value)} people a second at ${T.door_rate.value} a second per metre)` : ''}, or add a second opening.`;
  if (e.kind === 'stair') return 'Widen the stair or add a second one.';
  if (e.kind === 'lift') return 'Add a car or shorten the interval.';
  return 'Add a server or a second service point.';
}

export function findings(m: DesignModel): Finding[] {
  const { plan, config } = m, out: Finding[] = [], per = perRun(config), noun = anchorNoun(m);
  const arrived = statOf(m.people?.arrived_distinct ?? []).mean;

  // (1) Egress first (owner decision 2026-10-20, item 8): route length from each desk to the nearest exit-stair door vs
  // NBC / VBBL 3.4.2.5 (45 m sprinklered — the verdict, sprinklered assumed; 40 m unsprinklered shown beside it). The
  // "add an exit stair / move the core" lever exists only when a desk exceeds the limit; the relative core rules below
  // then lose their lever.
  const eg = egressOf(m);
  if (eg && eg.over.length) {
    const far = eg.over.reduce((b, r) => (r.exit!.m > b.exit!.m ? r : b), eg.over[0]), lv = far.level;
    out.push({ id: 'egress-over', q: 1, severity: far.exit!.m / eg.limit, certainty: 'geometry',
      text: `${eg.over.length} ${nounN(eg.over.length, noun)} ${eg.over.length === 1 ? 'is' : 'are'} more than ${eg.limit} m from ${exitWords(plan)} (farthest ${s1(far.exit!.m)} m, in ${zonesOf(plan, eg.over.map((r) => r.room))}); the limit is ${eg.limit} m sprinklered (sprinklered assumed) and ${eg.limit40} m unsprinklered (${eg.over40.length} ${noun} over).`,
      found: `${eg.over.length} ${nounN(eg.over.length, noun)} ${eg.over.length === 1 ? 'is' : 'are'} more than ${eg.limit} m from ${exitWords(plan)}, the farthest ${s1(far.exit!.m)} m (sprinklered limit; sprinklered assumed)`,
      number: `${s1(far.exit!.m)} m (from the drawing)`, pin: { level: lv, point: deskPin(plan, lv, eg.over.filter((r) => r.level === lv)) }, extent: eg.over.map((r) => r.point), ring: eg.over.map((r) => r.point), rooms: uniq(eg.over.map((r) => r.room)),
      // A code maximum is pass / fail: no materiality band on it (A).
      lever: `Add an exit stair or move the core nearer the ${sideOf(plan, lv, far.point)}.`, thresholds: ['egress_travel_m_sprinklered', 'egress_travel_m'], evidence: 'ev-core' });
  }
  const noCodeLever = eg && !eg.over.length ? `No code-based lever: every ${anchorOne(anchorNoun(m))} is within ${eg.limit} m of ${exitWords(plan)} (farthest ${s1(eg.max)} m; sprinklered assumed).` : undefined;
  // Core: desks above the level's 90th percentile (p90) vs level mean; plate crossing; lift wait.
  for (const lv of m.static.core.levels) {
    const rows = m.static.core.rows.filter((r) => r.level === lv.level && r.core);
    if (!rows.length) continue;
    const mean = lv.core_s.mean, group = worstTenth(rows, (r) => r.core!.s);
    const g = group.reduce((s, r) => s + r.core!.s, 0) / group.length, gm = group.reduce((s, r) => s + r.core!.m, 0) / group.length;
    const ratio = g / mean, pin = deskPin(plan, lv.level, group);
    if (ratio >= T.core_far_ratio.value && g >= T.core_far_min_s.value) {
      const where = `${zonesOf(plan, group.map((r) => r.room))}${m.plan.levels.length > 1 ? ` (${levelName(m.plan, lv.level)})` : ''}`;
      // Template headline (R4-FIX2c): "<n> desks in <zone> and <zone> walk <t> s to the nearest stair or lift".
      out.push({ id: `core-far-${lv.level}`, q: 1, severity: ratio / T.core_far_ratio.value, certainty: 'geometry',
        text: `${group.length} ${nounN(group.length, noun)} in ${where} walk ${s1(g)} s (${s1(gm)} m) to the nearest stair or lift, ${fmt(ratio, 1)} times the floor average of ${s1(mean)} s.`,
        found: `${group.length} ${nounN(group.length, noun)} in ${where} walk ${s1(g)} s to the nearest stair or lift; the floor average is ${s1(mean)} s`,
        number: `${s1(g)} s (from the drawing)`, pin: { level: lv.level, point: pin }, extent: group.map((r) => r.point), rooms: uniq(group.map((r) => r.room)),
        lever: `Consider a stair or core nearer the ${sideOf(plan, lv.level, pin)}, or a shallower plate.`, thresholds: ['core_far_ratio', 'core_far_min_s'], evidence: 'ev-core',
        value: g, limit: Math.max(T.core_far_ratio.value * mean, T.core_far_min_s.value), mkind: 'seconds', ...(noCodeLever ? { noLever: noCodeLever } : {}) });
    }
    const crossing = rows.filter((r) => r.crosses_plate);
    if (lv.crosses_plate_share > T.plate_cross_share.value) {
      const cp = crossing.length ? deskPin(plan, lv.level, crossing) : meanPt(rows.map((r) => r.point));
      const coreAt = meanPt(rows.map((r) => plan.vertical_links.find((v) => v.id === r.core!.ref)?.stops.find((s) => s.level === lv.level)?.point ?? r.point));
      out.push({ id: `core-cross-${lv.level}`, q: 1, severity: lv.crosses_plate_share / T.plate_cross_share.value, certainty: 'geometry',
        text: `${crossing.length} of ${rows.length} ${nounN(rows.length, noun)} on ${levelName(m.plan, lv.level)} (${pct(lv.crosses_plate_share)}) walk more than half the plate (over ${s1(lv.plate_len_m / 2)} m) to the nearest stair or lift, which sits at the ${sideOf(plan, lv.level, coreAt)}.`,
        found: `${crossing.length} of ${rows.length} ${nounN(rows.length, noun)} (${pct(lv.crosses_plate_share)}) walk more than half the plate, over ${s1(lv.plate_len_m / 2)} m, to the nearest stair or lift`,
        number: `${pct(lv.crosses_plate_share)} (from the drawing)`, pin: { level: lv.level, point: cp }, extent: crossing.map((r) => r.point), rooms: uniq(crossing.map((r) => r.room)),
        lever: `A central core, or a second stair at the ${sideOf(plan, lv.level, cp)}, would shorten these routes.`, thresholds: ['plate_cross', 'plate_cross_share'], evidence: 'ev-core',
        value: lv.crosses_plate_share, limit: T.plate_cross_share.value, mkind: 'share', ...(noCodeLever ? { noLever: noCodeLever } : {}) });
    }
  }
  const lw = m.metrics.lift_wait_mean_s;
  if (lw && Number.isFinite(lw.mean)) {
    const busiest = m.elements.find((e) => e.kind === 'lift');
    // Interval of the busiest lift (plan link value > run config); the wait itself is the mean over all lift boardings.
    const res = config.preset === 'residential', interval = liftInterval(config, plan, busiest?.id.slice(0, busiest.id.lastIndexOf(':')));
    const thr = res ? T.lift_awt_residential.value : T.lift_wait_interval.value * interval;
    // The lift wait comes from the lift model (0.55 × the dispatch interval + car capacity), not from the plan: the text
    // says so and never claims a design result (R4-FIX2d, owner items).
    if (lw.mean > thr) out.push({ id: 'lift-wait', q: 1, severity: lw.mean / thr, certainty: above(lw, thr),
      text: `Modelled lift waits average ${formatMeanCI(lw, 's')}, above ${res ? `the ${thr} s residential benchmark` : `0.6 times the assumed ${interval} s dispatch interval`}; this follows from the lift assumption, not from the plan.`,
      number: formatMeanCI(lw, 's'), pin: busiest?.at[0], lever: 'Check the dispatch interval and car count with the lift consultant before reading this as a plan result.',
      thresholds: [res ? 'lift_awt_residential' : 'lift_wait_interval'], evidence: 'ev-core', artefact: 'lift wait model (assumed interval)', value: lw.mean, limit: thr, mkind: 'seconds' });
  }

  // (2) Circulation: pinch points by time lost, one card per design element (R5-FIX1): a lift bank (cars of one level
  // within GROUP_M) is ONE element with its cars summed per seed; its severity is that sum ÷ the threshold, so the card
  // order is the worstElement order and pin Q2-1 is the worst element. At most 6 cards.
  for (const e of designElements(m).filter((x) => x.delay.mean >= T.delay_min_ps.value).slice(0, 6)) {
    const lever = elementLever(e), lv = e.level, bank = e.members.length > 1;
    const peak = Number.isFinite(e.worst_queue_t) ? `longest queue ${e.worst_queue} at ${clockOf(config, e.worst_queue_t)}` : '';
    const num = formatMeanCI(e.delay, PS);
    const longest = e.members.reduce((b, x) => (x.worst_queue > b.worst_queue ? x : b), e.members[0]);
    const text = bank
      ? `People lose ${num} queueing ${per} at ${e.name} (${e.members.length} cars)${peak ? `; ${peak} (${carName(plan, longest.id)})` : ''}; worst car ${carName(plan, e.members[0].id)} ${formatMeanCI(e.members[0].delay, PS)}.`
      : `People lose ${num} queueing ${per} at the ${e.name}${peak ? `, ${peak}` : ''}.`;
    const members = bank ? e.members.map((x): Finding => ({ id: `pinch-${x.id}`, q: 2, severity: x.delay.mean / T.delay_min_ps.value, certainty: above(x.delay, T.delay_min_ps.value),
      text: `${carName(plan, x.id)}: ${formatMeanCI(x.delay, PS)} lost ${per}${Number.isFinite(x.worst_queue_t) ? `, longest queue ${x.worst_queue} at ${clockOf(config, x.worst_queue_t)}` : ''}.`,
      number: formatMeanCI(x.delay, PS), pin: x.at.find((a) => a.level === lv) ?? x.at[0], lever, thresholds: ['delay_min_ps'], evidence: 'ev-circulation' })) : undefined;
    const room = e.kind === 'door' ? doorRoom(plan, e.id) : undefined;
    out.push({ id: bank ? `pinch-group-${e.members[0].id}` : `pinch-${e.id}`, q: 2, severity: e.delay.mean / T.delay_min_ps.value, certainty: above(e.delay, T.delay_min_ps.value),
      text, number: num, element: e.id, rooms: room ? [room] : [],
      found: `people lose ${num} queueing ${per} at ${bank ? e.name : `the ${e.name}`}`,
      pin: { level: lv, point: e.point }, ...(bank ? { extent: e.members.map((x) => x.at[0].point), members } : {}),
      lever, thresholds: ['delay_min_ps', ...(e.kind === 'door' ? ['door_rate' as const] : [])], evidence: 'ev-circulation',
      // Materiality per person who arrived (item 2): under 1 s a day each reads "≈ free flow".
      ...(arrived > 0 ? { value: e.delay.mean / arrived, limit: 0, mkind: 'seconds' as const } : {}) });
  }
  // Held in a crowd (owner decision 2026-10-20, item 3): time stopped by a full density cell, by room, ranked with the
  // queueing elements by person-seconds (same floor, delay_min_ps); the lever needs ≥ 1 s per person who arrived.
  for (const z of (heldZones(m) ?? []).filter((x) => x.room && x.stat.mean >= T.delay_min_ps.value).slice(0, 4)) {
    const room = plan.rooms.find((r) => r.id === z.room)!, pp = formatMeanCI(z.perPerson, 's');
    // Confidence labels (owner decision 2026-10-20): held time in a WC (the WC fallback point) or at reception (staff
    // stacked on one counter point, item 1.7) is a known model artefact — a model note, not a design finding.
    const art = room.tag === 'wc' ? 'artefact: WC fallback point' : room.tag === 'reception' ? 'artefact: reception staff stacking' : undefined;
    out.push({ id: `held-${z.room}`, q: 2, severity: z.stat.mean / T.delay_min_ps.value, certainty: above(z.stat, T.delay_min_ps.value), ...(art ? { artefact: art } : {}),
      text: `People are held in a crowd (stopped by a full spot, not a queue) for ${pp} a day per person who arrived in the ${z.name}: ${formatMeanCI(z.stat, PS)} ${per}.`,
      found: `people are held in a crowd for ${pp} a day each in the ${z.name} (${formatMeanCI(z.stat, PS)} ${per})`,
      number: `${pp} per person`, pin: { level: room.level, point: centroid(room.polygon) }, rooms: [room.id], element: `held:${room.id}`,
      lever: `Give the through-traffic its own clear 1.5–1.8 m walkway through the ${z.name}, or a bypass route around it.`, thresholds: ['delay_min_ps'], evidence: 'ev-circulation',
      how: `Held = queued because the next 1 m density cell is full, sampled every recorded frame (${m.config.run.record_every_steps * m.config.run.dt_s} s), by the walk-grid room of the spot; per person = ÷ people who arrived.`,
      value: z.perPerson.mean, limit: 0, mkind: 'seconds' });
  }

  // (3) Amenities: far groups, level changes, crowding, utilisation flag.
  for (const a of m.static.amenity) {
    const rows = a.rows.filter((r) => r.trip);
    if (!rows.length) continue;
    const mean = a.s.mean, group = worstTenth(rows, (r) => r.trip!.s), g = group.reduce((s, r) => s + r.trip!.s, 0) / group.length;
    const room = plan.rooms.find((r) => r.id === rows[0].trip!.ref);
    const name = amenityLabel(a.tag);
    if (a.other_level_share > T.amenity_other_level.value && mean >= T.amenity_far_min_s.value) {
      const lvls = [...new Set(rows.map((r) => r.level))].join(', ');
      out.push({ id: `amenity-level-${a.tag}`, q: 3, severity: mean / T.amenity_far_min_s.value, certainty: 'geometry',
        text: `${pct(a.other_level_share)} of ${noun} (${lvls}) must change floor to reach the ${name}: ${s1(mean)} s on average, ${s1(a.s.p90)} s for the slowest tenth.`,
        found: `${pct(a.other_level_share)} of ${noun} must change floor to reach the ${name}, ${s1(mean)} s on average`,
        number: `${s1(mean)} s (from the drawing)`, pin: room ? { level: room.level, point: centroid(room.polygon) } : undefined, tag: a.tag, rooms: a.rooms,
        lever: `Bring a ${name} onto the ${anchorOne(noun)} floor, or put it next to the core.`, thresholds: ['amenity_other_level', 'amenity_far_min_s'], evidence: 'ev-amenity',
        value: mean, limit: T.amenity_far_min_s.value, mkind: 'seconds' });
    } else if (g / mean >= T.amenity_far_ratio.value && g >= T.amenity_far_min_s.value) {
      const pin = deskPin(plan, group[0].level, group), where = zonesOf(plan, group.map((r) => roomIdAt(plan, r.level, r.point)));
      out.push({ id: `amenity-far-${a.tag}`, q: 3, severity: g / mean / T.amenity_far_ratio.value, certainty: 'geometry',
        text: `${group.length} ${nounN(group.length, noun)} in ${where} walk ${s1(g)} s to the nearest ${name}, ${fmt(g / mean, 1)} times the average of ${s1(mean)} s.`,
        found: `${group.length} ${nounN(group.length, noun)} in ${where} walk ${s1(g)} s to the nearest ${name}; the average is ${s1(mean)} s`,
        number: `${s1(g)} s (from the drawing)`, pin: { level: group[0].level, point: pin }, extent: group.map((r) => r.point), tag: a.tag, rooms: uniq(group.map((r) => roomIdAt(plan, r.level, r.point))),
        lever: `Consider a second ${name} near the ${sideOf(plan, group[0].level, pin)}.`, thresholds: ['amenity_far_ratio', 'amenity_far_min_s'], evidence: 'ev-amenity',
        value: g, limit: Math.max(T.amenity_far_ratio.value * mean, T.amenity_far_min_s.value), mkind: 'seconds' });
    }
  }
  // Crowding (owner decisions 2026-10-20, items 4–5): ranked by extra people (peak − places), not by %; a café / kitchen
  // is measured against its seat targets; one-place rooms (a 1-desk office with a visitor) are one grouped, low-ranked
  // note, never "over capacity".
  const onePlace: Finding[] = [];
  for (const c of m.crowd.filter((x) => seatedTag(x.tag) && x.capacity > 0)) {
    const seats = c.tag === 'cafe-kitchen' ? seatsOf(plan, c.room) : 0, places = seats || c.capacity, what = `${seats ? 'seat' : 'place'}${(seats || c.capacity) === 1 ? '' : 's'}`; // "1 place", "3 places" (UX loop 1, R6f)
    if (!(c.peak.mean > places * (seats ? T.cafe_seats.value : T.capacity.value))) continue;
    const room = plan.rooms.find((r) => r.id === c.room)!, name = withType(roomName(plan, c.room), amenityLabel(c.tag)), extra = c.peak.mean - places;
    const f: Finding = { id: `crowd-${c.room}`, q: 3, severity: 1 + extra, certainty: above(c.peak, places),
      text: `${name} peaks at ${formatMeanCI(c.peak, 'people')} for ${places} ${what} (${pct(c.peak.mean / places)}, ${fmt(extra, 1)} people more than ${what}).`,
      found: `${name} peaks at ${formatMeanCI(c.peak, 'people')} for ${places} ${what} (${pct(c.peak.mean / places)})`,
      number: formatMeanCI(c.peak, 'people'), pin: { level: c.level, point: centroid(room.polygon) }, tag: c.tag, rooms: [c.room],
      lever: seats ? `Scale the ${amenityLabel(c.tag)} seating with headcount, or add a second coffee point nearer the far desks.` : `Resize it or add a second ${amenityLabel(c.tag)}.`,
      thresholds: [seats ? 'cafe_seats' : 'capacity'], evidence: 'ev-amenity', value: c.peak.mean, limit: places, mkind: 'other' };
    if (places <= 1) onePlace.push(f); else out.push(f);
  }
  if (onePlace.length) {
    const extra = onePlace.reduce((s, f) => s + (f.value ?? 0) - (f.limit ?? 0), 0);
    const peakMax = Math.max(...onePlace.map((f) => m.crowd.find((c) => `crowd-${c.room}` === f.id)?.peak_max ?? 0));
    out.push({ id: 'crowd-one-place', q: 3, severity: extra, certainty: 'note', artefact: 'not crowding',
      text: `${onePlace.length} one-${anchorOne(noun)} room${onePlace.length > 1 ? 's' : ''} sometimes ${onePlace.length > 1 ? 'have' : 'has'} a visitor (up to ${fmt(peakMax, 0)} people at once): ${fmt(extra, 1)} extra people in all at their peaks — a visit, not crowding.`,
      number: `${fmt(extra, 1)} extra people`, rooms: onePlace.flatMap((f) => f.rooms ?? []), extent: onePlace.flatMap((f) => (f.pin ? [f.pin.point] : [])), pin: onePlace[0].pin,
      lever: 'None: a one-place office with a visitor is how it is meant to be used.', thresholds: ['capacity'], evidence: 'ev-amenity',
      members: onePlace.map((f) => ({ ...f, text: f.text.replace(/ \(.*\)\.$/, '.') })) });
  }
  for (const k of ['utilisation_average', 'utilisation_peak_hour'] as const) {
    const u = m.metrics[k];
    // A model flag, not a design finding (R5-FIX1c): listed under "Model notes".
    if (u && u.mean > T.utilisation_max.value) out.push({ id: `util-${k}`, q: 3, severity: 2, certainty: 'model flag', artefact: 'model flag: desk utilisation',
      text: `Desk utilisation (${k === 'utilisation_average' ? 'average' : 'peak hour'}) is ${formatMeanCI(u, '%', 100)} — over 100 % means two people were given one desk; read utilisation as invalid for this run.`,
      number: formatMeanCI(u, '%', 100), lever: 'Not a design lever: lower the population to one person per desk until the generator fix (Phase 7).', thresholds: ['utilisation_max'], evidence: 'ev-amenity' });
  }

  // (4) Collaboration (owner decision 2026-10-20, items 1 and 6): the headline is planned + chance encounters outside the
  // WCs per person per hour, where they happen. No set limit exists, so it is a note; better / worse is an A/B question
  // (scorecard, verdict basis Q4_VERDICT_BASIS, interim). The co-presence share and its 30 % benchmark carry no finding:
  // the share depends on desk pitch vs the 1.5 m radius.
  // The busiest spot outside WCs (R3-FIX7, display only): a WC cell is a model artefact (no stall targets).
  const { top, room: topRoom } = topEncounterCell(m);
  const topPin = top ? { level: top.level, point: [top.x0 + 0.5, top.y0 + 0.5] as Pt } : undefined;
  const nw = m.metrics.encounters_nonwc_per_ph, circ = m.metrics.encounters_circulation_share;
  if (top && nw) {
    const n = top.planned + top.chance || top.copresence, where = topRoom ? roomName(plan, topRoom.id) : top.level;
    const head = `${formatMeanCI(nw, PER_PH)} planned + chance encounters outside the WCs`;
    out.push({ id: 'encounters-where', q: 4, severity: 0.9, certainty: 'note',
      text: `${head}; the busiest 1 m spot outside the WCs is in ${where} with ${fmt(n, 1)} ${top.planned + top.chance ? 'planned or chance' : 'sitting-near'} encounters ${per}${circ ? `; ${formatMeanCI(circ, '%', 100)} of all encounters start in corridors` : ''}.`,
      found: `${head}; the busiest 1 m spot outside the WCs is in ${where}, ${fmt(n, 1)} encounters ${aRun(config)}`,
      number: formatMeanCI(nw, PER_PH), pin: topPin, rooms: topRoom ? [topRoom.id] : [], lever: 'Widen or furnish that spot, or route more trips past amenities, to keep encounters where they happen.', thresholds: [], evidence: 'ev-collab',
      how: `WC rooms are left out (the WC fallback point gathers people, a model artefact). Better or worse is read in the A/B scorecard on the ${Q4_VERDICT_BASIS === 'density' ? 'density-adjusted' : 'per-person-hour'} rate (${Q4_INTERIM}).`,
    });
  }
  // Materiality (item 2): past the limit by less than the band → "≈ at the limit", no lever.
  for (const f of out) {
    if (f.value === undefined || f.limit === undefined || !f.mkind || f.artefact) continue;
    if (!material(f.value - f.limit, f.limit === 0 ? f.value : f.limit, f.mkind)) {
      f.immaterial = true;
      f.noLever = f.limit === 0 ? `≈ free flow: under ${T.same_abs_s.value} s a day per person who arrived, so no lever.` : `≈ at the limit: within ${T.same_abs_s.value} s or ${fmt(100 * T.same_rel.value, 0)} % of it, so no lever.`;
    }
  }
  // Real findings first, model notes after (R5-FIX1c); "≈" (immaterial) cards after the material ones; then by severity.
  out.sort((a, b) => Number(!!a.artefact) - Number(!!b.artefact) || Number(!!a.immaterial) - Number(!!b.immaterial) || b.severity - a.severity || a.q - b.q || (a.id < b.id ? -1 : 1));
  out.forEach((f, i) => { f.rank = i + 1; });
  // Numbered within the question (R4-FIX2b), in rank order: Qn-1 is the first real finding of the question.
  const k: Record<number, number> = {};
  for (const f of out) f.qn = k[f.q] = (k[f.q] ?? 0) + 1;
  return out;
}

/** Egress (owner decision 2026-10-20, item 8): desks with a route to an exit-stair door, those over the sprinklered limit
 *  (the verdict) and over the unsprinklered one; null when the plan has no exit stair on an anchor level. */
export function egressOf(m: Pick<DesignModel, 'static'>) {
  // Levels with desks rank desks (as built); a level without desks ranks all its dwell places (spec §11 "Egress exit
  // points"; owner 2026-10-22, D1–D10, step 1), so a residential ground floor with a street exit gets a verdict.
  const places = m.static.places ?? [], placeLevels = new Set(places.map((p) => p.level));
  const all = [
    ...m.static.core.rows.filter((r) => !placeLevels.has(r.level)),
    ...places.map((p) => ({ anchor: p.target, level: p.level, point: p.point, room: p.room, stair: null, lift: null, core: null, crosses_plate: false, exit: p.exit, place: true as const })),
  ];
  const rows = all.filter((r) => r.exit);
  if (!rows.length) return null;
  const limit = T.egress_travel_m_sprinklered.value, limit40 = T.egress_travel_m.value;
  return { rows, limit, limit40, max: Math.max(...rows.map((r) => r.exit!.m)), mean: rows.reduce((s, r) => s + r.exit!.m, 0) / rows.length,
    over: rows.filter((r) => r.exit!.m > limit), over40: rows.filter((r) => r.exit!.m > limit40), none: all.length - rows.length };
}

/** What an exit is in the egress wording (§11, generalised step 1): "an exit-stair door" on a plan whose only exits are
 *  exit stairs (every plan before step 1 reads as before), else "an exit (stair door or street door)". */
export function exitWords(plan: Plan): string {
  return plan.entrances.some((e) => !!e.door && isExit(e)) ? 'an exit (stair door or street door)' : 'an exit-stair door';
}

/** The busiest 1 m encounter cell (planned + chance, then sitting near) outside the WCs, and whether the overall top lies
 *  in a WC. */
export function topEncounterCell(m: DesignModel, kinds: 'pc' | 'co' | 'any' = 'any'): { top?: DesignModel['enc'][number]; wcTop: boolean; room?: Plan['rooms'][number] } {
  const roomAt = (c: DesignModel['enc'][number]) => m.plan.rooms.find((r) => r.level === c.level && pointIn(r.polygon, [c.x0 + 0.5, c.y0 + 0.5]));
  const val = (c: DesignModel['enc'][number]) => (kinds === 'co' ? c.copresence : kinds === 'pc' ? c.planned + c.chance : c.planned + c.chance);
  const ranked = [...m.enc].filter((c) => kinds === 'any' || val(c) > 0).sort((a, b) => val(b) - val(a) || b.copresence - a.copresence);
  const wcTop = !!ranked[0] && isWc(roomAt(ranked[0])?.tag ?? '');
  const top = ranked.find((c) => !isWc(roomAt(c)?.tag ?? ''));
  return { top, wcTop, room: top ? roomAt(top) : undefined };
}

/** Zone words of a desk group (R4-FIX2c): the rooms' zones joined with "and" ("the east wing north and the west wing"),
 *  else the room list. */
export function zonesOf(plan: Plan, roomIds: (string | undefined)[]): string {
  const rooms = [...new Set(roomIds.filter((x): x is string => !!x))].map((id) => plan.rooms.find((r) => r.id === id)).filter((r): r is Plan['rooms'][number] => !!r);
  const zones = [...new Set(rooms.map((r) => /\(([^)]*\bwing\b[^)]*)\)/i.exec(r.label ?? '')?.[1]?.replace(/,.*$/, '').replace(/\s+[A-Z]{1,3}\d*$/, '').trim() ?? ''))];
  if (zones.length && zones.every(Boolean)) return andList(zones.map((z) => `the ${z}`));
  return roomNames(plan, rooms.map((r) => r.id));
}

/** Plain "why flagged" sentence with the thresholds in words (R4-FIX2c); sources go to a tooltip. */
export function whyText(f: Finding): string {
  const has = (k: ThresholdKey) => f.thresholds.includes(k), v = (k: ThresholdKey) => T[k].value;
  if (has('core_far_ratio')) return `Flagged because the slowest tenth of desks on this floor walk at least ${v('core_far_ratio')} times the floor average to a stair or lift, and at least ${v('core_far_min_s')} s.`;
  if (has('plate_cross_share')) return 'Flagged because more than half of the desks on this floor walk more than half the plate’s length to reach a stair or lift.';
  if (has('lift_wait_interval')) return `Flagged because the modelled wait is above ${v('lift_wait_interval')} times the assumed dispatch interval; it follows from the lift assumption.`;
  if (has('lift_awt_residential')) return `Flagged because the modelled wait is above the ${v('lift_awt_residential')} s residential benchmark.`;
  if (has('delay_min_ps')) return `Flagged because people lose at least ${v('delay_min_ps')} person-seconds a day queueing here (for example 10 people waiting 3 s each).`;
  if (has('amenity_other_level')) return `Flagged because more than half of the desks must change floor to reach it, and the average walk is at least ${v('amenity_far_min_s')} s.`;
  if (has('amenity_far_ratio')) return `Flagged because the slowest tenth of desks walk at least ${v('amenity_far_ratio')} times the average to the nearest one, and at least ${v('amenity_far_min_s')} s.`;
  if (has('egress_travel_m_sprinklered')) return `Flagged because the walk from a desk to the nearest exit-stair door is longer than ${v('egress_travel_m_sprinklered')} m, the building-code limit with sprinklers (sprinklered assumed; ${v('egress_travel_m')} m without).`;
  if (has('cafe_seats')) return 'Flagged because at its busiest more people are in the café than it has seats.';
  if (has('delay_min_ps') && f.id.startsWith('held-')) return `Flagged because people are held in a crowd here at least ${v('delay_min_ps')} person-seconds a day (for example 10 people stopped 3 s each).`;
  if (has('capacity')) return 'Flagged because at its busiest more people are in the room than it has seats.';
  if (has('utilisation_max')) return 'Flagged because more than one person was given the same desk (over 100 %): a model flag, not a design result.';
  if (has('copresence')) return 'Flagged because fewer than 30 % of the people present sit near someone they work with; observed offices reach about 30 %.';
  return 'A note, not a threshold: where encounters start.';
}

/** The plain caveat after a lever (R5-FIX2; until the owner sets limits): which rule flagged it, and that no code limit was
 *  checked. A relative rule reads "1.5 × the floor average". */
export function caveatOf(f: Pick<Finding, 'thresholds'>): string {
  const has = (k: ThresholdKey) => f.thresholds.includes(k), v = (k: ThresholdKey) => T[k].value;
  if (has('egress_travel_m_sprinklered')) return `(flagged by the building-code travel distance, NBC / VBBL 3.4.2.5, ${v('egress_travel_m_sprinklered')} m sprinklered — sprinklered assumed)`;
  const rule = has('core_far_ratio') ? `a relative rule, ${v('core_far_ratio')} × the floor average`
    : has('amenity_far_ratio') ? `a relative rule, ${v('amenity_far_ratio')} × the floor average`
    : has('plate_cross_share') ? 'a relative rule, more than half the desks cross half the plate'
    : has('amenity_other_level') ? 'a relative rule, more than half the desks change floor'
    : has('delay_min_ps') ? `a set rule, at least ${v('delay_min_ps')} person-seconds lost a day`
    : has('cafe_seats') ? 'a set rule, more people than seats'
    : has('capacity') ? 'a set rule, more people than places'
    : has('copresence') ? 'a relative rule, below the 30 % of observed offices'
    : 'a note, not a threshold';
  return `(flagged by ${rule}; no code limit checked)`;
}

/** The Answer of a question tab (R5-FIX2): one fact and one move, about the layer drawn, in plain names. */
export interface Answer {
  /** "27 desks in the east wing south walk 23.6 s …" (no leading "Found:"). */
  found: string;
  /** "Change: <lever> (flagged by …; no code limit checked)", or "No change needed …". */
  change: string;
  /** The finding the Answer quotes (pin Qn-1 when it is that question's first real finding). */
  finding?: string;
  /** Q2: the element it names (`DesignElement.id`). */
  element?: string;
  /** Rooms it names (always labelled on the plan, R5-FIX7). */
  rooms: string[];
}
/** "Found: … → Change: …" (the Answer box, the PNG footer and the 3D line). */
export const answerText = (a: Answer | null | undefined) => (a ? `Found: ${a.found}. → ${a.change}` : '');
/** The Change clause: the lever with its caveat, or — when the card carries no lever (materiality, or no code limit
 *  exceeded, items 2 and 8) — "No change needed" with the reason; never a verdict word for an immaterial number. */
const changeOf = (f: Finding) => (f.noLever ? `No change needed — ${f.noLever.replace(/\.$/, '')}` : `Change: ${f.lever.replace(/\.$/, '')} ${caveatOf(f)}`);

/** The Answer of a question tab (R4-FIX2a; R5-FIX2): from the question's first real finding (pin Qn-1), the layer drawn
 *  (Q3 amenity tag, Q4 encounter kinds) and the run-set means; null when the model cannot say. */
export function answerOf(m: DesignModel, q: Question, fs: readonly Finding[], tag = '', encKinds: 'pc' | 'co' = 'pc'): Answer | null {
  const real = fs.filter((f) => f.q === q && !f.artefact), top = real[0];
  const arrived = statOf(m.people?.arrived_distinct ?? []).mean, noun = anchorNoun(m), one = anchorOne(noun);
  const quote = (f: Finding): Answer => ({ found: f.found ?? f.text.replace(/\.$/, ''), change: changeOf(f), finding: f.id, element: f.element, rooms: f.rooms ?? [] });
  if (q === 1) {
    // Leads with metres to the nearest exit-stair door against the code limit (owner decision 2026-10-20, item 8).
    const eg = egressOf(m);
    if (eg) {
      const over = real.find((f) => f.id === 'egress-over');
      if (over) return quote(over);
      const code = `the farthest ${one} is ${fmtNum(eg.max)} m from ${exitWords(m.plan)} (mean ${fmtNum(eg.mean)} m), within the ${eg.limit} m limit (sprinklered assumed)${eg.over40.length ? `; ${eg.over40.length} ${noun} are over the ${eg.limit40} m unsprinklered limit` : ` and the ${eg.limit40} m unsprinklered limit`}`;
      const rel = top ? `; ${top.found ?? top.text.replace(/\.$/, '')}` : '';
      return { found: `${code}${rel}`, change: `No change needed — no ${one} exceeds the building-code travel distance (NBC / VBBL 3.4.2.5)${top ? ', so the relative core rule carries no lever' : ''}`, finding: top?.id, rooms: top?.rooms ?? [] };
    }
    if (top) return quote(top);
    const rows = m.static.core.rows.filter((r) => r.core), none = m.static.core.rows.length - rows.length;
    if (!rows.length) return null;
    const s = rows.map((r) => r.core!.s), max = Math.max(...s), mean = s.reduce((a, b) => a + b, 0) / s.length;
    return { found: `${none ? `${none} ${nounN(none, noun)} ${none === 1 ? 'has' : 'have'} no route to a stair or lift; the others reach one` : `every ${one} reaches a stair or lift`} within ${fmtNum(max)} s; the floor average is ${fmtNum(mean)} s`, change: 'No change needed', rooms: [] };
  }
  if (q === 2) {
    const w = worstElement(m), per = perRun(m.config);
    // The larger of the worst queueing element and the worst held-in-a-crowd zone leads (item 3: ranked by person-seconds).
    const hz = heldZones(m)?.[0];
    // A held zone that is a model artefact (WC point, reception stacking) never leads the Answer.
    const artefactZone = !!hz && fs.some((x) => x.id === `held-${hz.room}` && x.artefact);
    if (hz && hz.room && !artefactZone && (!w || hz.stat.mean > w.delay.mean)) {
      const f = real.find((x) => x.id === `held-${hz.room}`);
      if (f) return quote(f);
      return { found: `people are held in a crowd for ${formatMeanCI(hz.perPerson, 's')} a day each in the ${hz.name}, the most of any zone`, change: `No change needed (under the ${T.delay_min_ps.value} person-seconds a day that flag a zone)`, rooms: [hz.room] };
    }
    if (!w) return { found: `nobody queues at a door, stair, lift or service point, and nobody is held in a crowd${artefactZone ? ` outside the ${hz!.name} (a model artefact, see model notes)` : ''}`, change: 'No change needed', rooms: [] };
    const each = arrived > 0 ? ` (${fmtNum(w.delay.mean / arrived)} s for each person who arrived)` : '';
    const f = real.find((x) => x.element === w.id);
    const room = w.kind === 'door' ? doorRoom(m.plan, w.id) : undefined;
    return { found: `people lose ${formatMeanCI(w.delay, PS)} queueing ${per} at ${w.kind === 'door' || w.kind === 'service' ? 'the ' : ''}${w.name}, the worst element${each}`,
      change: f ? changeOf(f) : `No change needed (under the ${T.delay_min_ps.value} person-seconds a day that flag an element)`, finding: f?.id, element: w.id, rooms: room ? [room] : [] };
  }
  if (q === 3) {
    const sel = tag || top?.tag || m.static.amenity[0]?.tag || '';
    // The top finding is quoted only when it is about the amenity drawn (R5-FIX2).
    if (top && top.tag === sel) return quote(top);
    const forTag = real.find((f) => f.tag === sel);
    const a = m.static.amenity.find((x) => x.tag === sel), name = amenityLabel(sel);
    const crowd = m.crowd.filter((c) => c.tag === sel && c.peak.mean > 0).sort((x, y) => y.peak.mean / (y.capacity || 1) - x.peak.mean / (x.capacity || 1))[0];
    const busy = crowd ? `the busiest ${name} is ${roomName(m.plan, crowd.room)}, ${formatMeanCI(crowd.peak, 'people')} at its peak${crowd.capacity > 0 ? ` for ${crowd.capacity} places` : ''}` : '';
    const rows = a?.rows.filter((r) => r.trip) ?? [];
    const walk = a && rows.length ? `the average ${one} reaches the nearest ${name} in ${fmtNum(a.s.mean)} s; the slowest tenth (${fmtNum(a.s.p90)} s and more) are in ${zonesOf(m.plan, rows.filter((r) => r.trip!.s >= a.s.p90).map((r) => roomIdAt(m.plan, r.level, r.point)))}` : '';
    const found = [walk, busy].filter(Boolean).join('; ');
    if (!found) return null;
    const change = forTag ? changeOf(forTag) : `No change needed for the ${name}${top ? ` (finding Q3-${top.qn ?? 1} is about the ${amenityLabel(top.tag ?? '')})` : ''}`;
    return { found, change, finding: forTag?.id, rooms: uniq([crowd?.room, ...(forTag?.rooms ?? [])]) };
  }
  // Q4 (owner decisions 2026-10-20, items 1 and 6): the layer drawn. Planned + chance leads with the headline, planned +
  // chance encounters outside the WCs per person per hour; there is no set limit, so the move is an A/B comparison.
  // Sitting near each other carries the desk-pitch chip and no verdict.
  const cs = m.metrics.copresence_share, nw = m.metrics.encounters_nonwc_per_ph, dn = m.metrics.encounters_nonwc_density;
  const { top: cell, room } = topEncounterCell(m, encKinds);
  const where = room ? roomName(m.plan, room.id) : cell?.level ?? '';
  if (encKinds === 'co') {
    if (!cs) return null;
    return { found: `${formatMeanCI(cs, '%', 100)} of the people present sit near someone they work with [${CHIP_PITCH}]${cell ? `; the spot where most sit near each other is in ${where}, ${fmt(cell.copresence, 1)} ${aRun(m.config)}` : ''}`,
      change: `No verdict — the share ${CHIP_PITCH}, so it is not a design signal until validated`, rooms: room ? [room.id] : [] };
  }
  const match = real.find((f) => f.id === 'encounters-where');
  const change = `No set limit — compare plan options in A/B: higher is better on the ${Q4_VERDICT_BASIS === 'density' ? `density-adjusted rate${dn ? ` (here ${formatMeanCI(dn, '')})` : ''}` : 'per-person-hour rate'} (${Q4_INTERIM})`;
  if (match?.found) return { found: match.found, change, finding: match.id, rooms: match.rooms ?? [] };
  if (!nw && !cell) return null;
  return { found: `${nw ? `${formatMeanCI(nw, PER_PH)} planned + chance encounters outside the WCs` : 'planned and chance encounters'}${cell ? `; the busiest 1 m spot outside the WCs is in ${where}, ${fmt(cell.planned + cell.chance, 1)} encounters ${aRun(m.config)}` : ''}`, change, rooms: room ? [room.id] : [] };
}

/** Room display name for a room id (re-export for callers that format Answer rooms). */
export const roomDisplay = (plan: Plan, id: string) => displayName(plan.rooms.find((r) => r.id === id), id);

function pointIn(p: Pt[], [x, y]: Pt): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}

/** Room id at a point of a level (undefined outside the rooms). */
export const roomIdAt = (plan: Plan, level: string, p: Pt) => plan.rooms.find((r) => r.level === level && pointIn(r.polygon, p))?.id;
