// Ranked plain-language findings (P6 rework): one sentence + number + uncertainty + location pin + design lever each.
// Every rule names the thresholds it uses (thresholds.ts: a spec band or A). Severity = how far past its threshold the
// number is (1 = at the threshold); findings are ranked by severity, informational notes (severity < 1) last.
import { centroid, type Plan, type Pt, type RunConfig } from '@behavior-sim/sim-core';
import { fmt, fmtNum } from '../../charts/format';
import { amenityLabel, isWc, QUESTIONS, seatedTag, type DesignModel, type Question } from './model';
import { fmtStat, statOf, type Stat } from './stats';
import { liftInterval, THRESHOLDS as T, type ThresholdKey } from './thresholds';
import { planSide, roomList, roomName } from '../names';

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
  /** Number within its question (1 = most severe of that question, R4-FIX2b): pins and cards read "Q1-1". */
  qn?: number;
  /** A model artefact or assumption, not a result of the plan (WC fallback spot, a capacity-1 room, the lift wait model):
   *  never the Answer line (R4-FIX2a). */
  artefact?: string;
  /** "How computed" detail moved out of the sentence (sources, S-codes, spec sections, model notes; R4-FIX2d). */
  how?: string;
}

/** "Q1-2" on a question tab, "#9" when all questions are listed by rank (R4-FIX2b). */
export const pinLabel = (f: Pick<Finding, 'q' | 'qn' | 'rank'>, byQuestion: boolean) => (byQuestion ? `Q${f.q}-${f.qn ?? '–'}` : `#${f.rank ?? '–'}`);
/** Join plain items with commas and a final "and" ("A", "A and B", "A, B and C"). */
export const andList = (xs: readonly string[]) => (xs.length <= 1 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

const s1 = (v: number) => fmt(v, 1);
const pct = (v: number) => `${fmt(100 * v, 0)} %`;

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
const meanPt = (ps: Pt[]): Pt => [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length];
const roomNames = (plan: Plan, ids: string[]) => roomList(plan, ids);
const worstTenth = <T,>(rows: T[], key: (r: T) => number) => [...rows].sort((a, b) => key(b) - key(a)).slice(0, Math.max(1, Math.ceil(rows.length / 10)));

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

export function clockOf(config: RunConfig, t_s: number): string {
  const s = config.scenario.window.start_s + t_s, h = Math.floor(s / 3600) % 24, m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** What an anchor is called in sentences: units on a residential floor, desks otherwise. */
export const anchorNoun = (m: DesignModel) => (m.static.anchors.length && m.static.anchors.every((a) => a.kind === 'unit-door') ? 'units' : 'desks');

export function findings(m: DesignModel): Finding[] {
  const { plan, config } = m, out: Finding[] = [], per = perRun(config), noun = anchorNoun(m), Noun = noun[0].toUpperCase() + noun.slice(1);

  // (1) Core: desks above the level's 90th percentile (p90) vs level mean; plate crossing; lift wait.
  for (const lv of m.static.core.levels) {
    const rows = m.static.core.rows.filter((r) => r.level === lv.level && r.core);
    if (!rows.length) continue;
    const mean = lv.core_s.mean, group = worstTenth(rows, (r) => r.core!.s);
    const g = group.reduce((s, r) => s + r.core!.s, 0) / group.length, gm = group.reduce((s, r) => s + r.core!.m, 0) / group.length;
    const ratio = g / mean, pin = deskPin(plan, lv.level, group);
    if (ratio >= T.core_far_ratio.value && g >= T.core_far_min_s.value) {
      // Template headline (R4-FIX2c): "<n> desks in <zone> and <zone> walk <t> s to the nearest stair or lift".
      out.push({ id: `core-far-${lv.level}`, q: 1, severity: ratio / T.core_far_ratio.value, certainty: 'geometry',
        text: `${group.length} ${noun} in ${zonesOf(plan, group.map((r) => r.room))}${m.plan.levels.length > 1 ? ` (${lv.level})` : ''} walk ${s1(g)} s (${s1(gm)} m) to the nearest stair or lift, ${fmt(ratio, 1)} times the floor average of ${s1(mean)} s.`,
        number: `${s1(g)} s (from the drawing)`, pin: { level: lv.level, point: pin }, extent: group.map((r) => r.point),
        lever: `Consider a stair or core nearer the ${sideOf(plan, lv.level, pin)}, or a shallower plate.`, thresholds: ['core_far_ratio', 'core_far_min_s'], evidence: 'ev-core' });
    }
    const crossing = rows.filter((r) => r.crosses_plate);
    if (lv.crosses_plate_share > T.plate_cross_share.value) {
      const cp = crossing.length ? deskPin(plan, lv.level, crossing) : meanPt(rows.map((r) => r.point));
      const coreAt = meanPt(rows.map((r) => plan.vertical_links.find((v) => v.id === r.core!.ref)?.stops.find((s) => s.level === lv.level)?.point ?? r.point));
      out.push({ id: `core-cross-${lv.level}`, q: 1, severity: lv.crosses_plate_share / T.plate_cross_share.value, certainty: 'geometry',
        text: `${crossing.length} of ${rows.length} ${noun} on ${lv.level} (${pct(lv.crosses_plate_share)}) walk more than half the plate (over ${s1(lv.plate_len_m / 2)} m) to the nearest stair or lift, which sits at the ${sideOf(plan, lv.level, coreAt)}.`,
        number: `${pct(lv.crosses_plate_share)} (from the drawing)`, pin: { level: lv.level, point: cp }, extent: crossing.map((r) => r.point),
        lever: `A central core, or a second stair at the ${sideOf(plan, lv.level, cp)}, would shorten these routes.`, thresholds: ['plate_cross', 'plate_cross_share'], evidence: 'ev-core' });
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
      text: `Modelled lift waits average ${fmtStat(lw, 's')}, above ${res ? `the ${thr} s residential benchmark` : `0.6 times the assumed ${interval} s dispatch interval`}; this follows from the lift assumption, not from the plan.`,
      number: fmtStat(lw, 's'), pin: busiest?.at[0], lever: 'Check the dispatch interval and car count with the lift consultant before reading this as a plan result.',
      thresholds: [res ? 'lift_awt_residential' : 'lift_wait_interval'], evidence: 'ev-core', artefact: 'lift wait model (assumed interval)' });
  }

  // (2) Circulation: pinch points by time lost. Elements that share kind, level, lever and place (a lift bank: cars
  // within GROUP_M of each other) are one card with one pin (P6 review round 1, V3b); threshold and severity per element
  // are unchanged, a card ranks by its worst member. At most 6 cards.
  const pinch = m.elements.filter((x) => x.delay.mean >= T.delay_min_ps.value).map((e) => {
    const lever = e.kind === 'door'
      ? `Widen it${e.width_m ? ` (a ${s1(e.width_m)} m door passes ${s1(e.width_m * T.door_rate.value)} p/s at 2.25 p/s per m)` : ''}, or add a second opening.`
      : e.kind === 'stair' ? 'Widen the stair or add a second one.' : e.kind === 'lift' ? 'Add a car or shorten the interval.' : 'Add a server or a second service point.';
    const peak = Number.isFinite(e.worst_queue_t) ? `, longest queue ${e.worst_queue} at ${clockOf(config, e.worst_queue_t)}` : '';
    const f: Finding = { id: `pinch-${e.id}`, q: 2, severity: e.delay.mean / T.delay_min_ps.value, certainty: above(e.delay, T.delay_min_ps.value),
      text: `People lose ${fmtStat(e.delay, 'p·s')} queueing ${per} at the ${e.label}${peak}.`,
      number: fmtStat(e.delay, 'p·s'), pin: e.at[0], lever, thresholds: ['delay_min_ps', ...(e.kind === 'door' ? ['door_rate' as const] : [])], evidence: 'ev-circulation' };
    return { e, f };
  });
  // Same kind, lever and level, then single linkage in space; groups keep the severity order of their first member.
  const byKey = new Map<string, typeof pinch>();
  for (const x of pinch) { const k = `${x.e.kind}|${x.f.lever}|${x.f.pin?.level ?? x.e.id}`; (byKey.get(k) ?? byKey.set(k, []).get(k)!).push(x); }
  const groups = [...byKey.values()].flatMap((xs) => (xs[0].f.pin ? linkGroups(xs, (x) => x.f.pin!.point) : xs.map((x) => [x])))
    .sort((a, b) => pinch.indexOf(a[0]) - pinch.indexOf(b[0]));
  for (const g of groups.slice(0, 6)) {
    if (g.length === 1) { out.push(g[0].f); continue; }
    const ids = new Set(g.map((x) => x.e.id)), worst = g[0], lv = g[0].f.pin!.level;
    // Sum over the members, per seed (so the CI is that of the bank total).
    const sum = statOf(m.runs.map((r) => r.delays.reduce((s, d) => s + (ids.has(d.id) ? d.delay_ps : 0), 0)));
    const longest = g.reduce((b, x) => (x.e.worst_queue > b.e.worst_queue ? x : b), g[0]);
    const what = g[0].e.kind === 'lift' ? `Lift bank${bankName(g.map((x) => x.e.id)).replace(/^(?=.)/, ' ')}, ${g.length} cars` : `${g.length} ${g[0].e.kind === 'service' ? 'service points' : `${g[0].e.kind}s`} together`;
    out.push({ id: `pinch-group-${g[0].e.id}`, q: 2, severity: Math.max(...g.map((x) => x.f.severity)), certainty: above(sum, T.delay_min_ps.value),
      text: `People lose ${fmtStat(sum, 'p·s')} queueing ${per} at the ${what[0].toLowerCase()}${what.slice(1)}${m.plan.levels.length > 1 ? ` on ${lv}` : ''}; longest queue ${longest.e.worst_queue}${Number.isFinite(longest.e.worst_queue_t) ? ` at ${clockOf(config, longest.e.worst_queue_t)}` : ''} (${shortId(longest.e.id)}); worst car ${shortId(worst.e.id)} ${fmtStat(worst.e.delay, 'p·s')}.`,
      number: fmtStat(sum, 'p·s'), pin: { level: lv, point: meanPt(g.map((x) => x.f.pin!.point)) }, extent: g.map((x) => x.f.pin!.point), lever: g[0].f.lever, thresholds: g[0].f.thresholds, evidence: 'ev-circulation',
      members: g.map((x) => x.f) });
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
        number: `${s1(mean)} s (from the drawing)`, pin: room ? { level: room.level, point: centroid(room.polygon) } : undefined, tag: a.tag,
        lever: `Bring a ${name} onto the ${noun === 'units' ? 'unit' : 'desk'} floor, or put it next to the core.`, thresholds: ['amenity_other_level', 'amenity_far_min_s'], evidence: 'ev-amenity' });
    } else if (g / mean >= T.amenity_far_ratio.value && g >= T.amenity_far_min_s.value) {
      const pin = deskPin(plan, group[0].level, group);
      out.push({ id: `amenity-far-${a.tag}`, q: 3, severity: g / mean / T.amenity_far_ratio.value, certainty: 'geometry',
        text: `${group.length} ${noun} in ${zonesOf(plan, group.map((r) => roomIdAt(plan, r.level, r.point)))} walk ${s1(g)} s to the nearest ${name}, ${fmt(g / mean, 1)} times the average of ${s1(mean)} s.`,
        number: `${s1(g)} s (from the drawing)`, pin: { level: group[0].level, point: pin }, extent: group.map((r) => r.point), tag: a.tag,
        lever: `Consider a second ${name} near the ${sideOf(plan, group[0].level, pin)}.`, thresholds: ['amenity_far_ratio', 'amenity_far_min_s'], evidence: 'ev-amenity' });
    }
  }
  for (const c of m.crowd.filter((x) => seatedTag(x.tag) && x.capacity > 0 && x.peak.mean > x.capacity * T.capacity.value)) {
    const room = plan.rooms.find((r) => r.id === c.room)!;
    out.push({ id: `crowd-${c.room}`, q: 3, severity: c.peak.mean / c.capacity, certainty: above(c.peak, c.capacity),
      text: `${roomName(plan, c.room)} (${amenityLabel(c.tag)}) peaks at ${fmtStat(c.peak, 'people', 1)} for a capacity of ${c.capacity} (${pct(c.peak.mean / c.capacity)}).`,
      number: fmtStat(c.peak, 'people', 1), pin: { level: c.level, point: centroid(room.polygon) }, tag: c.tag,
      lever: `Resize it or add a second ${amenityLabel(c.tag)}.`, thresholds: ['capacity'], evidence: 'ev-amenity',
      // A one-seat room (a 1-desk office) "over capacity" is a visitor or a passer-by: an artefact until the owner sets the
      // capacity of 1-desk offices (owner question, round 4).
      ...(c.capacity <= 1 ? { artefact: 'capacity-1 room' } : {}) });
  }
  for (const k of ['utilisation_average', 'utilisation_peak_hour'] as const) {
    const u = m.metrics[k];
    if (u && u.mean > T.utilisation_max.value) out.push({ id: `util-${k}`, q: 3, severity: 2, certainty: 'model flag',
      text: `Desk utilisation (${k === 'utilisation_average' ? 'average' : 'peak hour'}) is ${fmtStat(u, '%', 0, 100)} — over 100 % means two people were given one desk; read utilisation as invalid for this run.`,
      number: fmtStat(u, '%', 0, 100), lever: 'Not a design lever: lower the population to one person per desk until the generator fix (Phase 7).', thresholds: ['utilisation_max'], evidence: 'ev-amenity' });
  }

  // (4) Collaboration: co-presence vs benchmark; where encounters happen.
  const cs = m.metrics.copresence_share;
  // The busiest spot outside WCs (R3-FIX7, display only): a WC cell is a model artefact (no stall targets), so the next
  // non-WC spot is shown and badged; the counting rule stays with the owner.
  const roomAtCell = (c: DesignModel['enc'][number]) => m.plan.rooms.find((r) => r.level === c.level && pointIn(r.polygon, [c.x0 + 0.5, c.y0 + 0.5]));
  const ranked = [...m.enc].sort((a, b) => (b.planned + b.chance) - (a.planned + a.chance) || b.copresence - a.copresence);
  const wcTop = !!ranked[0] && isWc(roomAtCell(ranked[0])?.tag ?? '');
  const top = ranked.find((c) => !isWc(roomAtCell(c)?.tag ?? ''));
  const topPin = top ? { level: top.level, point: [top.x0 + 0.5, top.y0 + 0.5] as Pt } : undefined;
  // The 30 % benchmark is an office observation (S37): not applied to a residential preset.
  if (config.preset !== 'residential' && cs && Number.isFinite(cs.mean) && cs.mean < T.copresence.value) {
    out.push({ id: 'copresence-low', q: 4, severity: 1 + (T.copresence.value - cs.mean) / T.copresence.value, certainty: cs.n < 2 ? 'single seed' : cs.mean + cs.ci < T.copresence.value ? 'clear' : 'within noise',
      text: `${fmtStat(cs, '%', 1, 100)} of the people present sit near someone they work with, below the 30 % seen in observed offices.`,
      number: fmtStat(cs, '%', 1, 100), pin: topPin, lever: QUESTIONS[4].lever[0].toUpperCase() + QUESTIONS[4].lever.slice(1) + '.', thresholds: ['copresence'], evidence: 'ev-collab',
      how: 'Benchmark: co-presence headline of observed offices (source S37).' });
  }
  const circ = m.metrics.encounters_circulation_share;
  if (top && circ) {
    const room = m.plan.rooms.find((r) => r.level === top.level && pointIn(r.polygon, [top.x0 + 0.5, top.y0 + 0.5]));
    const n = top.planned + top.chance || top.copresence;
    out.push({ id: 'encounters-where', q: 4, severity: 0.9, certainty: 'note',
      text: `${fmtStat(circ, '%', 0, 100)} of encounters start in corridors; the busiest 1 m spot${wcTop ? ' outside the WCs' : ''} is in ${room ? roomName(plan, room.id) : top.level} with ${fmt(n, 1)} ${top.planned + top.chance ? 'planned or chance' : 'sitting-near'} encounters ${per}.`,
      number: fmtStat(circ, '%', 0, 100), pin: topPin, lever: 'Widen or furnish that spot, or route more trips past amenities, to keep encounters where they happen.', thresholds: [], evidence: 'ev-collab',
      ...(wcTop ? { how: 'The busiest cell overall lies in a WC: the WC fallback point (no stall targets) gathers people, a model artefact, so the next spot is shown.', artefact: 'WC excluded' } : {}) });
  }
  out.sort((a, b) => b.severity - a.severity || a.q - b.q || (a.id < b.id ? -1 : 1));
  out.forEach((f, i) => { f.rank = i + 1; });
  // Numbered within the question (R4-FIX2b), in rank order.
  const k: Record<number, number> = {};
  for (const f of out) f.qn = k[f.q] = (k[f.q] ?? 0) + 1;
  return out;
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
  if (has('capacity')) return 'Flagged because at its busiest more people are in the room than it has seats.';
  if (has('utilisation_max')) return 'Flagged because more than one person was given the same desk (over 100 %): a model flag, not a design result.';
  if (has('copresence')) return 'Flagged because fewer than 30 % of the people present sit near someone they work with; observed offices reach about 30 %.';
  return 'A note, not a threshold: where encounters start.';
}

/** The one-sentence Answer of a question tab (R4-FIX2a), from its top finding that is not an artefact and the run-set
 *  means; '' when the model cannot say. */
export function answerOf(m: DesignModel, q: Question, fs: readonly Finding[], tag = ''): string {
  const top = fs.find((f) => f.q === q && !f.artefact);
  const arrived = statOf(m.people.arrived_distinct).mean, noun = anchorNoun(m);
  if (q === 1) {
    const rows = m.static.core.rows.filter((r) => r.core), none = m.static.core.rows.length - rows.length;
    if (!rows.length) return '';
    const s = rows.map((r) => r.core!.s).sort((a, b) => a - b), max = s[s.length - 1], p90 = s[Math.max(0, Math.ceil(0.9 * s.length) - 1)];
    const slow = rows.filter((r) => r.core!.s >= p90);
    const where = top?.id.startsWith('core-far') && top.extent ? zonesOf(m.plan, rows.filter((r) => top.extent!.some((p) => p[0] === r.point[0] && p[1] === r.point[1])).map((r) => r.room)) : zonesOf(m.plan, slow.map((r) => r.room));
    return `${none ? `${none} ${noun} have no route to a stair or lift; the others` : `Every ${noun === 'units' ? 'unit' : 'desk'}`} reach${none ? '' : 'es'} a stair or lift within ${fmtNum(max)} s; the longest walks (${fmtNum(p90)} s and more) are in ${where}.`;
  }
  if (q === 2) {
    const tot = m.metrics.queue_delay_total_ps, worst = m.elements.find((e) => e.delay.mean > 0);
    if (!tot || !(arrived > 0)) return '';
    if (!worst) return 'Nobody queues long enough to matter: no door, stair, lift or service point holds people up.';
    return `About ${fmtNum(tot.mean / arrived)} s per arrived person per day is lost queueing; the worst element is the ${worst.label} (${fmtNum(worst.delay.mean / arrived)} s each).`;
  }
  if (q === 3) {
    if (top?.id.startsWith('crowd-')) { const c = m.crowd.find((x) => `crowd-${x.room}` === top.id); if (c) return `${roomName(m.plan, c.room)} is the most crowded amenity: it peaks at ${fmtNum(c.peak.mean, 'people')} people for ${c.capacity} places.`; }
    const a = m.static.amenity.find((x) => x.tag === (top?.tag ?? tag)) ?? m.static.amenity.find((x) => x.tag === tag) ?? m.static.amenity[0];
    if (!a) return '';
    const rows = a.rows.filter((r) => r.trip), slow = rows.filter((r) => r.trip!.s >= a.s.p90);
    return `The average ${noun === 'units' ? 'unit' : 'desk'} reaches the nearest ${amenityLabel(a.tag)} in ${fmtNum(a.s.mean)} s; the slowest tenth (${fmtNum(a.s.p90)} s and more) are in ${zonesOf(m.plan, slow.map((r) => roomIdAt(m.plan, r.level, r.point)))}.`;
  }
  // Q4 follows its top finding like the other questions; the headline metric itself waits for the owner (R4-DS2/DS3).
  const cs = m.metrics.copresence_share, circ = m.metrics.encounters_circulation_share;
  if (top?.id === 'copresence-low' && cs) return `${fmtNum(100 * cs.mean, 'pct')} % of the people present sit near someone they work with, below the about 30 % seen in observed offices.`;
  if (top?.id === 'encounters-where' && circ) { const where = top.text.split('; ')[1]?.replace(/\.$/, ''); return `${fmtNum(100 * circ.mean, 'pct')} % of encounters start in corridors${where ? `; ${where}` : ''}.`; }
  if (cs) return `${fmtNum(100 * cs.mean, 'pct')} % of the people present sit near someone they work with${circ ? `; ${fmtNum(100 * circ.mean, 'pct')} % of encounters start in corridors` : ''}.`;
  return '';
}

function pointIn(p: Pt[], [x, y]: Pt): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}

/** Room id at a point of a level (undefined outside the rooms). */
export const roomIdAt = (plan: Plan, level: string, p: Pt) => plan.rooms.find((r) => r.level === level && pointIn(r.polygon, p))?.id;
