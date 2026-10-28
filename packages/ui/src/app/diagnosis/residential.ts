// Residential problem cards (spec §11.5.1 "Generic diagnosis problems and moves"; owner 2026-10-22, D1–D10, step 3). The
// generic problem types worded per programme: overfull, far, through-dwell, exposed, pinch, egress, vertical-wait,
// encounter. Numbers come from the residential design metrics of sim-core (`metrics/residentialDesign.ts`, read-only over
// the run's events and the regenerated population) and the static egress origins; wording and moves from the library's
// residential entry (`judge.nouns`, `judge.moves`). A residential card never says "desk" or "working day"; encounter
// cards are descriptive (no score, no code, no benchmark, no move). Readings are recorded in decisions.md (A).
import { centroid, type Plan, type ProgrammeTag, type Pt, type ResSpace, type ResidentialRun } from '@behavior-sim/sim-core';
import { CONFIDENCE_LABEL, type Confidence, type ConfidenceClass } from '../design/confidence';
import { designElements, type DesignModel } from '../design/model';
import { THRESHOLDS as T } from '../design/thresholds';
import { roomName } from '../names';
import { sideOf } from '../design/findings';
import type { Move, MoveAction, Problem } from './derive';

/** What the residential builder needs from `diagnose` (its formatting, wording and move helpers). */
export interface ResCtx {
  m: DesignModel;
  fx: (v: number, d?: number) => string;
  W: (id: string, vars?: Record<string, string | number>) => { title: string; effect: string; rec: { params?: Record<string, { v: unknown }> } };
  freshId: (ids: Iterable<string>, base: string) => string;
  seeds: string;
  base: (p: Omit<Problem, 'rank' | 'robust' | 'seeds'> & { seeds?: string }) => Problem;
}

const LABEL: Partial<Record<ProgrammeTag, string>> = {
  'parcel-room': 'parcel room', laundry: 'laundry', 'garbage-room': 'garbage room', 'bike-room': 'bike room', amenity: 'amenity room', storage: 'storage room',
};
const labelOf = (t: ProgrammeTag) => LABEL[t] ?? t;
const conf = (cls: ConfidenceClass, assumptions: string[], tip: string): Confidence => ({ cls, label: CONFIDENCE_LABEL[cls], drivers: [], assumptions, tip });
const EXACT = 'exact, from the drawing';
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const plural = (n: number, one: string, many = `${one}s`) => (Math.round(n) === 1 ? one : many);

/** Name of a destination space: a room's name, or "the ‹label› area in the ‹room›" for a programme zone. */
function spaceName(plan: Plan, s: Pick<ResSpace, 'id' | 'kind' | 'tag' | 'room'>): string {
  return s.kind === 'zone' ? `${labelOf(s.tag)} area in the ${roomName(plan, s.room)}` : roomName(plan, s.id);
}
const planEdit = (w: { title: string; effect: string }, template: string, params: Record<string, unknown>): Move => ({ title: w.title, effect: w.effect, action: { kind: 'plan-edit', template, params } });
const newPlan = (w: { title: string; effect: string }): Move => ({ title: w.title, effect: w.effect, action: { kind: 'new-plan', note: 'needs a new plan option (not a what-if)' } });
const element = (w: { title: string; effect: string }, level: string, segment: [Pt, Pt], note: string): Move => ({ title: w.title, effect: w.effect, action: { kind: 'element', preset: 'screen', level, segment, note } as MoveAction });
/** A short segment through a point along the longer side of a polygon (a preloaded screen). */
function screenAt(poly: readonly Pt[], at: Pt, len: number): [Pt, Pt] {
  const xs = poly.map((q) => q[0]), ys = poly.map((q) => q[1]), wide = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
  const r = (v: number) => Math.round(v * 1000) / 1000, h = len / 2;
  return wide ? [[r(at[0] - h), r(at[1])], [r(at[0] + h), r(at[1])]] : [[r(at[0]), r(at[1] - h)], [r(at[0]), r(at[1] + h)]];
}
const clock = (h: number) => `${String(Math.floor(h) % 24).padStart(2, '0')}:00`;

export function residentialProblems(c: ResCtx): Problem[] {
  const { m, fx, W, base, freshId } = c, plan = m.plan, st = m.static.residential;
  const out: Problem[] = [];
  if (!st) return out;
  const runs = m.runs.map((r) => r.residential).filter((r): r is ResidentialRun => !!r);
  const simulated = runs.length > 0;
  const nounOne = 'home', nouns = 'homes';
  const roomIds = new Set(plan.rooms.map((r) => r.id)), targetIds = () => plan.targets.map((t) => t.id), doorIds = () => plan.doors.map((d) => d.id);
  const roomOfZone = (id: string) => plan.zones.find((z) => z.id === id)?.room;
  const simConf = conf('assumption', ['residential trip rates and hour profiles (library, A)'], 'simulated with the library rates of the residential entry');

  // overfull: a destination space whose peak (dwells, or trips that wanted it first) exceeds its places.
  for (const s of st.spaces) {
    if (!simulated) break;
    const rs = runs.map((r) => r.spaces.find((x) => x.id === s.id)).filter((x): x is NonNullable<typeof x> => !!x);
    const peak = mean(rs.map((x) => Math.max(x.peak, x.demand)));
    const limit = s.kind === 'zone' ? s.capacity : Math.min(s.places || s.capacity, s.capacity);
    if (!(peak > limit + 1e-9)) continue;
    const name = spaceName(plan, s), extra = Math.ceil(peak - limit - 1e-9), room = s.kind === 'zone' ? s.room : s.id;
    const lv = s.level, pin = s.point, label = labelOf(s.tag);
    const moves: Move[] = [];
    if (s.kind === 'room') moves.push(planEdit(W('res-overfull-grow', { name, n: Math.ceil(peak) }), 'grow-room', { room, N: Math.ceil(peak) }));
    const ids = Array.from({ length: Math.max(1, extra) }, (_, i) => freshId(targetIds(), `${room}-place-${i + 1}`));
    moves.push(planEdit(W('res-overfull-places', { n: Math.max(1, extra), name }), 'add-places', { room, N: Math.max(1, extra), ids }));
    const newId = freshId(roomIds, `${lv}-${s.tag}-new`);
    moves.push(planEdit(W('res-overfull-amenity', { label }), 'add-amenity', { programme: s.tag, level: lv, label: cap(label), id: newId, door_id: freshId(doorIds(), `${newId}-door`) }));
    if (s.kind === 'room') { const w = W('res-overfull-suggest', { name }); moves.push({ title: w.title, effect: w.effect, action: { kind: 'suggest-layouts', space: { kind: 'room', id: s.id } } }); }
    const t = mean(rs.map((x) => (x.demand > x.peak ? x.demand_t : x.peak_t)).filter(Number.isFinite));
    out.push(base({ id: `overfull-${s.id}`, kind: 'overfull' as Problem['kind'], findings: [],
      title: `The ${name} has more people wanting it than places at its peak`, tag: cap(name), short: `the ${name} overflows at its peak`,
      where: `${cap(name)} · ${limit} ${plural(limit, 'place')}`,
      why: `At its busiest **${fx(peak)} people** want the ${name}${Number.isFinite(t) ? ` (around ${clock(m.config.scenario.window.start_s / 3600 + t / 3600)})` : ''}, which has **${limit} ${plural(limit, 'place')}**; the others go to a farther ${label} or wait.`,
      people: extra, perPerson_s: null, score: null, code: false, rankBasis: 'people over the places at the peak; time lost not quantified',
      bench: [`Places: ${limit}`], moves, confidence: simConf, level: lv, pin, rooms: [{ id: room, role: 'selected' }], desks: [], rowKeys: [] }));
  }

  // far: walk from the homes to the nearest space of each destination tag × the library trip rate.
  const tags = [...new Set(st.far.map((r) => r.tag))];
  for (const tag of tags) {
    const visits = st.visits[tag] ?? 0;
    if (!(visits > 0)) continue;
    const rows = st.far.filter((r) => r.tag === tag);
    const s = mean(rows.map((r) => r.s)), mm = mean(rows.map((r) => r.m)), other = rows.filter((r) => r.levels > 0).length / rows.length;
    if (!(other >= T.amenity_other_level.value || s >= T.amenity_far_min_s.value)) continue;
    const sp = st.spaces.find((x) => x.id === rows[0].space)!, name = spaceName(plan, sp), label = labelOf(tag);
    const per = 2 * s * visits, week = visits * 7;
    const lv = rows[0].level, newId = freshId(roomIds, `${lv}-${tag}-new`);
    out.push(base({ id: `far-${tag}`, kind: 'far' as Problem['kind'], findings: [],
      title: `The ${name} is ${fx(mm)} m from the ${nouns}: ${rows.length} ${nouns} walk it about ${fx(week, 1)} times a week`,
      tag: `Far: ${label}`, short: `the ${name} is far from the ${nouns}`,
      where: `${rows.length} ${nouns} · ${fx(100 * other)} % on another floor`,
      why: `Each trip to the ${name} is about **${fx(s)} s** each way (lift wait included)${other > 0 ? `; ${fx(100 * other)} % of the ${nouns} change floor for it` : ''}.`,
      people: rows.length, perPerson_s: per, score: per * rows.length, code: false,
      rankBasis: `${fx(visits, 2)} visits a day per ${nounOne} × the walk there and back (library rates, A)`,
      bench: [`Walk each way: ${fx(s)} s`], moves: [planEdit(W('res-far-amenity', { label: `${/^[aeiou]/.test(label) ? 'an' : 'a'} ${label}` }), 'add-amenity', { programme: tag, level: lv, label: cap(label), id: newId, door_id: freshId(doorIds(), `${newId}-door`) }), newPlan(W('res-far-new', { label }))],
      confidence: conf('geometry', [], 'walk routes on the drawing; trip rates from the library'), seeds: EXACT, level: sp.level, pin: sp.point,
      rooms: [{ id: sp.kind === 'zone' ? sp.room : sp.id, role: 'amenity' }], desks: rows.map((r) => ({ level: r.level, point: r.point })), rowKeys: [] }));
  }

  // through-dwell: a main walk (entrance → lifts / stair) crosses a destination space.
  for (const t of st.through) {
    const sp = st.spaces.find((x) => x.id === t.space)!, name = spaceName(plan, sp), room = sp.kind === 'zone' ? roomOfZone(sp.id)! : sp.id;
    const arr = simulated ? mean(runs.map((r) => r.arrivals[t.entrance] ?? 0)) : NaN;
    const ent = plan.entrances.find((e) => e.id === t.entrance), entName = ent?.kind === 'loading' ? 'lane door' : `${ent?.kind ?? 'street'} door`;
    const shape = sp.kind === 'zone' ? plan.zones.find((z) => z.id === sp.id)!.polygon : plan.rooms.find((r) => r.id === sp.id)!.polygon;
    const d = ent?.door ? plan.doors.find((x) => x.id === ent.door) : undefined;
    const from: Pt = d ? [(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2] : centroid(shape);
    const wW = W('res-through-walkway', { name });
    out.push(base({ id: `through-${t.space}-${t.entrance}`, kind: 'through-dwell' as Problem['kind'], findings: [],
      title: `The walk from the ${entName} to the lifts crosses the ${name}`, tag: cap(name), short: `people walk through the ${name}`,
      where: `${cap(name)} · on the walk from the ${entName}`,
      why: `People coming in through the ${entName}${Number.isFinite(arr) ? ` (**${fx(arr)} arrivals** in the simulated day)` : ''} walk across the ${name}, past the people who stay there.`,
      people: Number.isFinite(arr) ? arr : 0, perPerson_s: null, score: null, code: false, rankBasis: 'arrivals that cross the space; time lost not quantified',
      bench: [], moves: [element(W('res-through-screen', { name }), t.level, screenAt(shape, centroid(shape), 3.2), `A 1.5 m screen along the ${name}: drag it to the edge the walk passes.`),
        planEdit(W('res-through-opening', { name }), 'add-opening', { room, id: freshId(doorIds(), `${room}-opening`) }),
        planEdit(wW, 'clear-walkway', { room, width: Number(wW.rec.params?.width?.v ?? 1.6), route: [from, sp.point] })],
      confidence: conf('geometry', [], 'the walk on the drawing; arrivals simulated'), seeds: EXACT, level: t.level, pin: sp.point, rooms: [{ id: room, role: 'selected' }], desks: [], rowKeys: [] }));
  }

  // exposed: unit entries on other homes' walks to the core (passes in the run).
  if (st.exposed.length) {
    const byLevel = new Map<string, { n: number; passes: number; worst: number; door: string; point: Pt; unit: string }>();
    for (const e of st.exposed) {
      const passes = simulated ? mean(runs.map((r) => e.passed_by.reduce((a, u) => a + (r.unit_door_crossings[u] ?? 0), 0))) : e.passed_by.length;
      const b = byLevel.get(e.level) ?? { n: 0, passes: 0, worst: -1, door: e.door, point: e.point, unit: e.unit };
      b.n++; b.passes += passes;
      if (passes > b.worst) { b.worst = passes; b.door = e.door; b.point = e.point; b.unit = e.unit; }
      byLevel.set(e.level, b);
    }
    const [lv, b] = [...byLevel].sort((x, y) => y[1].passes - x[1].passes || (x[0] < y[0] ? -1 : 1))[0];
    const corridor = plan.doors.find((d) => d.id === b.door)?.rooms.find((r) => r !== b.unit && r !== 'outside') ?? b.unit;
    const name = roomName(plan, b.unit), cpoly = plan.rooms.find((r) => r.id === corridor)?.polygon ?? [b.point];
    out.push(base({ id: `exposed-${lv}`, kind: 'exposed' as Problem['kind'], findings: [],
      title: `${b.n} ${plural(b.n, nounOne, nouns)} on ${lv} have their entries on other ${nouns}' walks to the lifts`, tag: `Entries in view (${lv})`, short: `${nouns} entries on ${lv} are passed by neighbours`,
      where: `${b.n} unit entries on ${lv} (sensitive places)`,
      why: `Neighbours walking to the lifts pass within 1.5 m of these entries: about **${fx(b.worst)} passes** in the simulated day at the busiest one (${name}). A proxy for the gaze "in view" count, which the diagnosis does not run.`,
      people: b.n, perPerson_s: null, score: null, code: false, rankBasis: 'unit entries passed by neighbours; time not quantified',
      bench: [], moves: [element(W('res-exposed-screen', { name }), lv, screenAt(cpoly, b.point, 1.5), `A frosted screen beside the entry of ${name}: drag it to where the walk passes.`),
        planEdit(W('res-exposed-opening', { name }), 'add-opening', { room: corridor, id: freshId(doorIds(), `${corridor}-opening`) })],
      confidence: conf('geometry', ['the 1.5 m pass radius (A)'], 'walk routes on the drawing'), seeds: c.seeds, level: lv, pin: b.point, rooms: [{ id: b.unit, role: 'selected' }], desks: [], rowKeys: [] }));
  }

  // pinch: the element with the most queueing (a lift stop counts for residential, §11.5.1).
  const el = simulated ? designElements(m).find((e) => e.delay.mean >= T.delay_min_ps.value) : undefined;
  if (el) {
    const waits = el.members.reduce((a, x) => a + x.waits.mean, 0), per = waits > 0 ? el.delay.mean / waits : 0;
    const lift = runs.flatMap((r) => r.lift), byPop = (p: string) => lift.filter((x) => x.population === p).reduce((a, x) => a + x.waits, 0) / Math.max(1, runs.length);
    const moves: Move[] = el.kind === 'lift' ? [newPlan(W('res-pinch-lift'))]
      : el.kind === 'door' ? [planEdit(W('res-pinch-widen', { to: '' }), 'widen-door', { door: el.members[0].id, by: 0.3 }), planEdit(W('res-pinch-opening', { name: el.name }), 'add-opening', { room: plan.doors.find((d) => d.id === el.members[0].id)?.rooms.find((r) => r !== 'outside') ?? plan.rooms[0].id, id: freshId(doorIds(), `${el.members[0].id}-2`) })]
      : el.kind === 'stair' ? [newPlan(W('res-pinch-lift'))]
      : [planEdit(W('res-pinch-service'), 'add-service-point', { service_point: el.members[0].id, along: [1, 0], target_id: freshId(targetIds(), `${el.members[0].id}-counter-2`), id: freshId(plan.service_points.map((x) => x.id), `${el.members[0].id}-2`) })];
    out.push(base({ id: `pinch-${el.id}`, kind: 'pinch' as Problem['kind'], findings: [], title: `People queue at the ${el.name}`, tag: cap(el.name), short: `people queue at the ${el.name}`,
      where: `${cap(el.name)}${el.kind === 'lift' ? ` · residents ${fx(byPop('resident'))}, couriers ${fx(byPop('courier'))}, visitors ${fx(byPop('visitor'))} lift waits in the day` : ''}`,
      why: `**${fx(waits)} people** wait here in the simulated day, **${fx(per, 1)} s** each: about **${fx(el.delay.mean / 60)} person-minutes**.`,
      people: waits, perPerson_s: per, score: el.delay.mean, code: false, rankBasis: 'queueing time ÷ people who waited',
      bench: [`Flag from ${T.delay_min_ps.value} person-seconds a day`], moves: moves.length ? moves : [newPlan(W('res-pinch-lift'))],
      confidence: simConf, level: el.level, pin: el.point, rooms: [], desks: [], rowKeys: [] }));
  }

  // egress: unit entry doors and the farthest points of shared rooms (§11); "no exit on this level" listed.
  const origins = (m.static.places ?? []).filter((p) => p.type === 'unit-door' || p.type === 'shared');
  if (origins.length) {
    const lim40 = T.egress_travel_m.value, lim45 = T.egress_travel_m_sprinklered.value;
    const withExit = origins.filter((o) => o.exit), none = origins.filter((o) => !o.exit);
    const far = withExit.reduce<typeof withExit[number] | null>((b, o) => (!b || o.exit!.m > b.exit!.m ? o : b), null);
    const over = withExit.filter((o) => o.exit!.m > lim40);
    if (over.length || none.length) {
      const code = withExit.some((o) => o.exit!.m > lim45), lv = far?.level ?? none[0].level, side = sideOf(plan, lv, far?.point ?? none[0].point);
      const noneLv = [...new Set(none.map((o) => o.level))];
      out.push(base({ id: 'egress-res', kind: 'egress', findings: [],
        title: over.length ? `${over.length} ${plural(over.length, 'entry', 'entries')} and shared rooms are farther than ${lim40} m from an exit` : `No exit on ${noneLv.join(', ')}`,
        tag: 'Exit distance', short: over.length ? `${over.length} places farther than ${lim40} m from an exit` : `no exit on ${noneLv.join(', ')}`,
        where: `${over.length} of ${withExit.length} places over ${lim40} m${noneLv.length ? ` · no exit on this level: ${noneLv.join(', ')}` : ''}`,
        why: `${far ? `The farthest place is **${fx(far.exit!.m, 1)} m** from an exit; the code allows ${lim45} m with sprinklers (sprinklers assumed) and ${lim40} m without.` : ''}${noneLv.length ? ` Places on ${noneLv.join(', ')} have no exit on their level (listed with no distance).` : ''}`,
        people: over.length + none.length, perPerson_s: null, score: null, code, rankBasis: code ? 'building-code failure: ranked first' : 'places beyond the unsprinklered limit; time not quantified',
        bench: [`Code: ${lim45} m to an exit (sprinklered; ${lim40} m if not) — ${code ? 'fails' : 'passes with sprinklers'}`],
        moves: [newPlan(W('res-egress-stair', { side: `the ${side}`, noun: nouns, limit: lim45 })), newPlan(W('res-egress-core', { side: `the ${side}` }))],
        confidence: conf('geometry', ['sprinklers assumed'], 'routes on the drawing'), seeds: EXACT, level: lv, pin: far?.point ?? none[0].point,
        rooms: [], desks: over.map((o) => ({ level: o.level, point: o.point })), rowKeys: [] }));
    }
  }

  // vertical-wait: lift waits by hour vs the S12 benchmark (residents, couriers and visitors together).
  if (simulated) {
    const bench = T.lift_awt_residential.value;
    const byHour = new Map<number, { n: number; sum: number }>();
    for (const r of runs) for (const x of r.lift) { const b = byHour.get(x.hour) ?? { n: 0, sum: 0 }; b.n += x.waits; b.sum += x.waits * x.mean_s; byHour.set(x.hour, b); }
    const hours = [...byHour].map(([h, b]) => ({ h, n: b.n / runs.length, mean: b.sum / Math.max(1, b.n) })).filter((x) => x.n >= 2 && x.mean > bench);
    if (hours.length) {
      const worst = hours.reduce((a, b) => (b.mean > a.mean ? b : a)), people = hours.reduce((a, x) => a + x.n, 0), per = hours.reduce((a, x) => a + x.n * (x.mean - bench), 0) / Math.max(1e-9, people);
      const lv = plan.vertical_links.find((v) => v.type === 'elevator')?.stops[0];
      out.push(base({ id: 'vertical-wait', kind: 'vertical-wait' as Problem['kind'], findings: [],
        title: `Lift waits reach ${fx(worst.mean)} s at ${clock(worst.h)}–${clock(worst.h + 1)} (benchmark 25–${bench} s)`, tag: 'Lift wait', short: `lift waits above ${bench} s at the peaks`,
        where: hours.map((x) => `${clock(x.h)}: ${fx(x.mean)} s, ${fx(x.n)} waits`).join(' · '),
        why: `In the hours shown the mean lift wait is above the S12 residential benchmark (25–${bench} s): **${fx(people)} waits**, about **${fx(per)} s** over it each.`,
        people, perPerson_s: per, score: people * per, code: false, rankBasis: `waits over ${bench} s (S12) × seconds over it`,
        bench: [`S12: 25–${bench} s average wait`], moves: [newPlan(W('res-vertical-car'))],
        confidence: simConf, level: lv?.level ?? plan.levels[0].id, pin: lv?.point ?? centroid(plan.rooms[0].polygon), rooms: [], desks: [], rowKeys: [] }));
    }
  }

  // encounter: descriptive, no verdict (no residential benchmark).
  if (simulated) {
    const enc = new Map<string, number>();
    for (const r of runs) for (const x of r.encounters) if (x.kind !== 'candidate') enc.set(x.room, (enc.get(x.room) ?? 0) + x.n / runs.length);
    const total = [...enc.values()].reduce((a, b) => a + b, 0);
    if (total > 0) {
      const ppl = mean(runs.map((r) => r.people.resident + r.people.visitor + r.people.courier));
      const top = [...enc].filter(([id]) => id).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const names = top.map(([id]) => roomName(plan, id));
      const first = plan.rooms.find((r) => r.id === top[0]?.[0]);
      out.push(base({ id: 'encounter', kind: 'encounter' as Problem['kind'], findings: [],
        title: `Neighbours cross paths about ${fx(total)} times a day, mostly in the ${names.join(', ')}`, tag: 'Encounters', short: 'where neighbours meet',
        where: top.map(([id, n]) => `${roomName(plan, id)}: ${fx(n)}`).join(' · '),
        why: `About **${fx(ppl > 0 ? total / ppl : 0, 1)} encounters per person** in the simulated day. Descriptive: there is no residential benchmark, so no verdict.`,
        people: 0, perPerson_s: null, score: null, code: false, rankBasis: 'descriptive (no residential benchmark)',
        bench: [], moves: [], confidence: simConf, level: first?.level ?? plan.levels[0].id, pin: first ? centroid(first.polygon) : centroid(plan.rooms[0].polygon),
        rooms: top.map(([id]) => ({ id, role: 'selected' as const })), desks: [], rowKeys: [] }));
    }
  }
  return out;
}
