// Population generator (spec §8, §2.2–2.4, §9 v1 meeting rule). Emits the Phase 2 `ScriptedActor` shape plus planned events.
// Draws: `generator` stream for ranks, impairment, desks (§8 desk policy), hosts, meetings, visitor waits, lunch; `arrivals`
// stream for entrance choice and arrival / departure instants — all in actor-id order.
import { meetingRate, type Goal, type Profile, type RunConfig, type ScriptedActor } from '../config';
import { PRIORITY, type PlannedEvent } from '../events/types';
import { centroid, dist, distPointSeg, edges, pointInPolygon, type Pt } from '../geom';
import type { Plan, Room, Target } from '../plan/schema';
import { hexLattice } from '../plan/targets';
import { isBlocking } from '../plan/elements';
import { hashedStream, type Streams, type Xoshiro128 } from '../rng';
import { hotDeskScores } from './deskScore';
import { anchorPopulation, density, expectedOccupancy, isAnchor, isOfficeAnchor, kMeas, scenarioFactor } from './occupancy';
import { fraction } from './schedules';
import { clockToSim, hourToSim, resolveScenario, type Scenario } from './scenario';
import { generateResidential, type ResidentialReport } from './residential';
import { entrancesReaching, generatePublic } from './public';
import { isBoundedOfficeEmployee, officeDaySchedule, type OfficeDaySchedule } from './officeDay';

export const VISIT_DWELL_S = 1800; // A: a visitor stands at the host's desk for 30 min
const PERCH_CLEAR_M = 0.6; // A: a perch point keeps this distance from every target and obstacle

/** `residential` (step 3, §9): the generation report — Σ of the Poisson draws K per §9 id — when the config has the block. */
export interface Population { actors: ScriptedActor[]; events: PlannedEvent[]; warnings: string[]; residential?: ResidentialReport }

export function generatePopulation(plan: Plan, config: RunConfig, streams: Streams): Population {
  const warnings: string[] = [];
  const sc = resolveScenario(plan, config);
  const gen = streams.generator, arr = streams.arrivals;
  const profile = (role: Profile['role']) => config.profiles.find((p) => p.role === role);
  const occ = profile('occupant') ?? { share: 1, access: 'occupant', mobility: { impaired_share: 0 }, host_required: false } as Profile;
  const anchors = sc.rooms.filter(isAnchor);
  const hours = hourInstants(sc);
  const windowLen = (sc.hour1 - sc.hour0) * 3600;

  // Presence per anchor room per hour instant: round the summed formula, then largest remainder across rooms (§8).
  // Office anchors (owner 2026-11-03, model fixes §9.1 C4): one rounding of the sum, split by largest remainder.
  const pop = anchors.map((r) => anchorPopulation(r, config));
  const office = officePopulation(anchors, config, hours);
  for (const [i, n] of office.pop) pop[i] = n;
  const present = hours.map((h) => allocate(anchors.map((r, i) => (office.pop.has(i) ? (pop[i] * fraction(config, r.tag, h)) / office.sMax : Math.min(pop[i], expectedOccupancy(r, config, h)))), pop));

  const reachMemo = new Map<string, Set<string>>();
  const reachOf = (r: Room) => reachMemo.get(r.id) ?? reachMemo.set(r.id, entrancesReaching(plan, r)).get(r.id)!;
  const actors: ScriptedActor[] = [];
  const officeDays = new Map<number, OfficeDaySchedule>();
  anchors.forEach((r, ri) => {
    const targets = plan.targets.filter((t) => t.room === r.id && t.assignment === 'assigned').concat(plan.targets.filter((t) => t.room === r.id && t.assignment !== 'assigned'));
    if (!targets.length) { if (pop[ri] > 0) warnings.push(`W_NO_TARGETS rooms/${r.id}: anchor room without targets — population skipped`); return; }
    const office = isOfficeAnchor(r);
    if (!office && pop[ri] > targets.length) warnings.push(`W_TARGETS_SHARED rooms/${r.id}: ${pop[ri]} actors over ${targets.length} targets`);
    const ranks = permutation(pop[ri], gen);
    for (let i = 0; i < pop[ri]; i++) {
      const sched = presenceIntervals(hours.map((_, hi) => ranks[i] < present[hi][ri]));
      // Office desks are assigned after every presence interval is known (deskAssignment, below); units keep their target.
      const { arrive_s, agenda, depart } = buildAgenda(office ? '' : targets[i % targets.length].id, sched, hours, config, arr);
      // Never present in the window (rank ≥ max presence): still part of the population P, arrives after the run ends.
      actors.push({
        role: 'occupant', arrive_s: agenda.length ? arrive_s : windowLen + config.run.dt_s, entrance: drawEntrance(sc, arr, reachOf(r)), agenda, depart, anchor: r.id,
        impaired: gen.float() < occ.mobility.impaired_share, access: r.tag === 'unit' ? 'invited' : occ.access,
      });
      if (isBoundedOfficeEmployee(plan, config, actors[actors.length - 1])) {
        const id = actors.length - 1, a = actors[id], day = officeDaySchedule(config, id)!;
        officeDays.set(id, day);
        applyOfficeShift(a, { target: '' }, day, config, windowLen);
      }
    }
  });
  const P = actors.length;
  deskAssignment(plan, config, actors, warnings, gen, windowLen);
  const reservedLunches = boundedLunches(plan, config, actors, officeDays, windowLen, warnings);

  // Visitors (§2.2, §9): reception check-in (access public → invited), wait in the lobby until the host collects, then the
  // host's desk, then leave.
  const vis = profile('visitor');
  const counter = plan.targets.find((t) => t.type === 'counter' && plan.rooms.find((r) => r.id === t.room)?.tag === 'reception');
  const nVisitors = vis && vis.share > 0 && P > 0 ? Math.round((P * vis.share) / occ.share) : 0;
  // Hosts: occupants present at some point in the window (an empty agenda = never present, no desk to visit).
  const hosts = actors.map((_, id) => id).filter((id) => actors[id].agenda.length > 0);
  if (nVisitors && !counter) warnings.push('W_NO_RECEPTION: visitors skipped — no counter target in a reception room');
  else if (nVisitors && !hosts.length) warnings.push('W_NO_HOST: visitors skipped — no occupant present in the window');
  else if (nVisitors) {
    const wait = waitPlace(plan, counter!);
    const [w0, w1] = config.parameters.visitor.wait_s;
    for (let i = 0; i < nVisitors; i++) {
      const arrive_s = arr.float() * Math.max(0, windowLen - VISIT_DWELL_S - 600);
      // A host present for the whole expected visit when there is one (A), else any occupant present in the window.
      const t0 = arrive_s + 300, t1 = t0 + VISIT_DWELL_S;
      const here = hosts.filter((id) => presentAt(actors[id], t0) && presentAt(actors[id], t1));
      const pool = here.length ? here : hosts;
      const host = pool[Math.floor(gen.float() * pool.length)];
      const wait_s = w0 + gen.float() * (w1 - w0);
      const at = goalAt(actors[host], t0);
      actors.push({
        role: 'visitor', arrive_s, entrance: drawEntrance(sc, arr), host,
        agenda: [{ target: counter!.id }, { ...wait, dwell_s: wait_s, collect: true }, { ...placeOf(at), posture: 'standing', dwell_s: VISIT_DWELL_S }],
        depart: true, impaired: gen.float() < vis!.mobility.impaired_share, access: vis!.access,
      });
    }
  }

  // Staff (A): stand at reception (or the first public room); bounded office mode gives them an individual shift.
  const staff = profile('staff');
  const nStaff = staff && staff.share > 0 && P > 0 ? Math.round((P * staff.share) / occ.share) : 0;
  const post = counter ? { target: counter.id } : publicPoint(plan);
  const staffDays = new Map<number, OfficeDaySchedule>();
  for (let i = 0; i < nStaff && post; i++) {
    actors.push({ role: 'staff', arrive_s: 0, entrance: drawEntrance(sc, arr), agenda: [{ ...post, posture: 'standing' }], depart: false, impaired: gen.float() < staff!.mobility.impaired_share, access: staff!.access });
    if (isBoundedOfficeEmployee(plan, config, actors[actors.length - 1])) {
      const id = actors.length - 1, day = officeDaySchedule(config, id)!;
      applyOfficeShift(actors[id], { ...post, posture: 'standing' }, day, config, windowLen);
      staffDays.set(id, day);
    }
  }
  reservedLunches.push(...boundedLunches(plan, config, actors, staffDays, windowLen, warnings));

  // Meetings (§2.1 S16 shape; owner 2026-11-03, model fixes §9.1 C1): M = ⌊r × N ÷ s̄ + 0.5⌋ meetings a day, N = office
  // occupants who come in, r = meeting.per_person_day, s̄ = the mean of meeting.size; ⌈M/2⌉ in random_window, then ⌊M/2⌋
  // at fixed_s, drawn in that order from `generator`: start (random slot only), size, participants among the occupants
  // present for the whole meeting and in no earlier-drawn meeting that overlaps it. M = 2 is exactly the old draw sequence.
  const events: PlannedEvent[] = [...reservedLunches];
  const m = config.parameters.meeting;
  if (plan.rooms.some((r) => r.tag === 'meeting')) {
    const N = actors.slice(0, P).filter((a) => a.agenda.length > 0 && anchors.some((r) => r.id === a.anchor && isOfficeAnchor(r))).length;
    const M = Math.floor((meetingRate(config) * N) / ((m.size[0] + m.size[1]) / 2) + 0.5);
    const nRandom = Math.ceil(M / 2);
    for (let k = 0; k < M; k++) {
      const clock = k < nRandom ? m.random_window[0] + gen.float() * (m.random_window[1] - m.random_window[0]) : m.fixed_s;
      const t = clockToSim(config, clock);
      if (t < 0 || t + m.duration_s > windowLen) continue;
      const busy = new Set(events.filter((e) => e.t_start_s < t + m.duration_s && t < e.t_start_s + e.duration_s).flatMap((e) => e.participants));
      const pool = actors.map((_, id) => id).filter((id) => {
        const day = officeDays.get(id);
        const lunchOverlap = day && clock < day.lunch_end_clock_s && day.lunch_start_clock_s < clock + m.duration_s;
        return id < P && !busy.has(id) && !lunchOverlap && presentAt(actors[id], t) && presentAt(actors[id], t + m.duration_s);
      });
      const size = Math.min(pool.length, m.size[0] + Math.floor(gen.float() * (m.size[1] - m.size[0] + 1)));
      if (size < m.size[0]) { warnings.push(`W_MEETING_SKIPPED at ${clock}s: ${pool.length} occupants present`); continue; }
      const participants = sample(pool, size, gen);
      events.push({ kind: 'meeting', participants, t_start_s: t, duration_s: m.duration_s, space: { tag: 'meeting', capacity: size, nearest_to: actors[participants[0]].anchor } });
    }
  }

  if (!config.parameters.office_day) events.push(...lunches(plan, config, actors, P, events, gen));
  // Step 3 (§9, §5): residential trips, visitors and couriers, drawn last from their own sub-streams; new actors take ids
  // after every legacy actor. Absent block (office preset) = nothing drawn.
  let residential: ResidentialReport | undefined;
  if (config.residential) {
    const res = generateResidential(plan, config, actors, anchors.filter((r) => r.tag === 'unit'), windowLen, warnings);
    actors.push(...res.actors);
    residential = res.report;
  }
  // §11.8 W5 (whole-building): customers and public staff from the "pub:" sub-streams, ids after every residential visitor
  // and courier. Absent `public` block = nothing drawn.
  if (config.public) actors.push(...generatePublic(plan, config, { shares: sc.shares }, warnings));
  return residential ? { actors, events, warnings, residential } : { actors, events, warnings };
}

function applyOfficeShift(actor: ScriptedActor, post: Goal, day: OfficeDaySchedule, config: RunConfig, windowLen: number) {
  const arrival = clockToSim(config, day.arrival_clock_s), departure = clockToSim(config, day.departure_clock_s);
  const overlaps = departure > 0 && arrival < windowLen;
  actor.arrive_s = overlaps ? Math.max(0, arrival) : windowLen + config.run.dt_s;
  actor.agenda = overlaps ? [{ ...post, until_s: departure }] : [];
  actor.depart = overlaps;
}

/** One real reserved lunch uses the exact duration included in its person's bounded shift. */
function boundedLunches(plan: Plan, config: RunConfig, actors: ScriptedActor[], days: Map<number, OfficeDaySchedule>, windowLen: number, warnings: string[]): PlannedEvent[] {
  const events: PlannedEvent[] = [], L = config.parameters.lunch;
  for (const [id, day] of days) {
    const a = actors[id], g = a.agenda[0];
    if (!g) continue;
    const start = clockToSim(config, day.lunch_start_clock_s), end = clockToSim(config, day.lunch_end_clock_s);
    if (end <= 0 || start >= windowLen) continue;
    const target = g.target ? plan.targets.find(t => t.id === g.target) : undefined;
    const room = plan.rooms.find(r => r.id === (a.anchor ?? target?.room))
      ?? (g.point ? plan.rooms.find(r => r.level === g.level && pointInPolygon(g.point!, r.polygon)) : undefined);
    const u = day.lunch_location_u;
    let loc = u < L.location.desk ? 'desk' : u < L.location.desk + L.location['cafe-kitchen'] ? 'cafe-kitchen' : 'out';
    if (loc === 'cafe-kitchen' && !plan.rooms.some(r => r.tag === 'cafe-kitchen')) loc = 'desk';
    if (loc === 'desk' && !g.target) {
      loc = 'out'; warnings.push(`W_OFFICE_LUNCH_OUTSIDE actor/${id}: no desk lunch target; reserved lunch uses an outside break`);
    }
    if (loc !== 'out' && !room) {
      loc = 'out'; warnings.push(`W_OFFICE_LUNCH_OUTSIDE actor/${id}: no resolved lunch room; reserved lunch uses an outside break`);
    }
    if (loc === 'out') {
      if (start < 0) a.arrive_s = end; // Already out at recording start; first observed presence is the return.
      else a.agenda.splice(0, 1, { ...g, until_s: start }, { exit: true, until_s: end, lunch: true }, { ...g });
    } else {
      const clippedStart = Math.max(0, start);
      events.push({ kind: 'lunch', participants: [id], t_start_s: clippedStart, duration_s: end - clippedStart,
        space: loc === 'desk' ? { tag: room!.tag, target: g.target! } : { tag: 'cafe-kitchen', nearest_to: room!.id }, priority: PRIORITY.lunch });
    }
  }
  return events;
}

/**
 * Lunch (§2.1 `lunch`, §9): one draw per generated office occupant per day — whether (p), start, duration, location — taken
 * only when the actor is present for the whole lunch in one presence interval and no meeting of its own overlaps it (skeleton
 * wins, §9; A). Desk and cafe-kitchen lunches are planned events at PRIORITY.lunch; an out-of-building lunch splits the desk
 * goal around an exit whose absence is the lunch duration (A: the walk out and back is inside it). Without a cafe-kitchen in
 * the plan the café share eats at the desk (A).
 */
function lunches(plan: Plan, config: RunConfig, actors: ScriptedActor[], P: number, meetings: PlannedEvent[], gen: Xoshiro128): PlannedEvent[] {
  const L = config.parameters.lunch, out: PlannedEvent[] = [];
  if (!(L.p > 0)) return out;
  const hasCafe = plan.rooms.some((r) => r.tag === 'cafe-kitchen');
  for (let id = 0; id < P; id++) {
    const a = actors[id];
    const room = plan.rooms.find((r) => r.id === a.anchor);
    if (!room || !isOfficeAnchor(room) || !a.agenda.length) continue;
    const takes = gen.float() < L.p;
    const start = clockToSim(config, truncNormal(gen, L.start_mean_s, L.start_sd_s, L.start_clip_s));
    const dur = truncNormal(gen, L.duration_mean_s, L.duration_sd_s, L.duration_clip_s);
    const u = gen.float();
    if (!takes) continue;
    const gi = intervalGoal(a, start, start + dur);
    if (gi < 0) continue;
    if (meetings.some((e) => e.participants.includes(id) && e.t_start_s < start + dur && start < e.t_start_s + e.duration_s)) continue;
    const loc = u < L.location.desk ? 'desk' : u < L.location.desk + L.location['cafe-kitchen'] ? (hasCafe ? 'cafe-kitchen' : 'desk') : 'out';
    const g = a.agenda[gi];
    if (loc === 'out') {
      a.agenda.splice(gi, 1, { ...g, until_s: start }, { exit: true, until_s: start + dur, lunch: true }, { ...g });
      continue;
    }
    // A perched occupant (no desk target, §8 overflow) eats at its perch, which is its agenda goal: no event (A). A spaceless
    // lunch would run wherever the actor stood at its start (a wc trip it cut) and leave it there afterwards.
    if (loc === 'desk' && !g.target) continue;
    const space = loc === 'cafe-kitchen' ? { tag: 'cafe-kitchen' as const, nearest_to: room.id } : { tag: room.tag, target: g.target! };
    out.push({ kind: 'lunch', participants: [id], t_start_s: start, duration_s: dur, space, priority: PRIORITY.lunch });
  }
  return out;
}

/** Normal deviate truncated to [lo, hi] by rejection (bounded; clamps after 64 tries). */
function truncNormal(rng: Xoshiro128, mean: number, sd: number, [lo, hi]: [number, number]): number {
  for (let k = 0; k < 64; k++) { const x = mean + sd * rng.normal(0, 1); if (x >= lo && x <= hi) return x; }
  return Math.min(hi, Math.max(lo, mean));
}

/** Index of the non-exit agenda goal whose presence interval holds [t0, t1], −1 if none. */
function intervalGoal(a: ScriptedActor, t0: number, t1: number): number {
  let start = a.arrive_s;
  for (let i = 0; i < a.agenda.length; i++) {
    const g = a.agenda[i];
    if (g.exit) { start = g.until_s ?? Infinity; continue; }
    const end = g.until_s ?? Infinity;
    if (t0 >= start && t1 <= end) return i;
    start = end;
  }
  return -1;
}

/** The non-exit goal an actor is at at time t (its desk or perch), else its first goal. */
function goalAt(a: ScriptedActor, t: number): Goal {
  const i = intervalGoal(a, t, t);
  return a.agenda[i >= 0 ? i : 0];
}

const placeOf = (g: Goal): Goal => (g.target !== undefined ? { target: g.target } : { level: g.level, point: g.point });

/**
 * Desk assignment (spec §8, owner 2026-10-18 and 2026-10-20). A desk is held only by an actor who is present, never two at
 * once. Which desk is `occupancy.desk_policy`:
 * - "assigned" (default): before the day, each office-anchor occupant who comes in (non-empty agenda) gets its own desk among
 *   the `assigned` targets of its anchor room, drawn at random (`generator` stream), and keeps it for every presence interval
 *   of the day, absences included. When a room has more such occupants than desks, the desks go to the occupants present
 *   longest (ties: actor id) and the rest are overflow (A).
 * - "hot-desk": presence intervals in start order; each takes the free `assigned` desk of its anchor room with the highest
 *   §2.1 `desk.hot_desk_score` + Gumbel noise × `noise_scale` (`generator` stream, one draw per free desk in plan order).
 * An interval without a desk of its own takes a free `shared` (touchdown) target of its room, else one of any office anchor
 * room, else a perch point in its anchor room (A). A desk is held from arrival to departure, including an out-of-building
 * lunch (A). Every interval without a desk is logged `W_NO_DESK` (A: a warning, one per interval).
 */
function deskAssignment(plan: Plan, config: RunConfig, actors: ScriptedActor[], warnings: string[], gen: Xoshiro128, windowLen: number) {
  type Iv = { id: number; gi: number; start: number; end: number; room: Room };
  const ivs: Iv[] = [];
  actors.forEach((a, id) => {
    const room = plan.rooms.find((r) => r.id === a.anchor);
    if (!room || !isOfficeAnchor(room)) return;
    let start = a.arrive_s;
    a.agenda.forEach((g, gi) => {
      if (g.exit) { start = g.until_s ?? Infinity; return; }
      ivs.push({ id, gi, start, end: g.until_s ?? Infinity, room });
    });
  });
  if (!ivs.length) return;
  ivs.sort((x, y) => x.start - y.start || x.id - y.id || x.gi - y.gi);
  const officeAnchors = plan.rooms.filter(isOfficeAnchor);
  const officeRooms = new Set(officeAnchors.map((r) => r.id));
  const deskOf = (roomId: string) => plan.targets.filter((t) => t.room === roomId && t.assignment === 'assigned');
  const hot = config.occupancy.desk_policy === 'hot-desk';

  // "assigned": own desks drawn before the day.
  const owned = new Map<number, Target>();
  if (!hot) {
    const presence = new Map<number, number>();
    for (const iv of ivs) presence.set(iv.id, (presence.get(iv.id) ?? 0) + Math.min(iv.end, windowLen) - iv.start);
    for (const r of officeAnchors) {
      const desks = deskOf(r.id);
      const who = [...presence.keys()].filter((id) => actors[id].anchor === r.id).sort((x, y) => presence.get(y)! - presence.get(x)! || x - y);
      if (!desks.length || !who.length) continue;
      const perm = permutation(desks.length, gen);
      who.slice(0, desks.length).forEach((id, k) => owned.set(id, desks[perm[k]]));
    }
  }
  const score = hot ? hotDeskScores(plan, officeAnchors, config.parameters.desk.hot_desk_score) : new Map<string, number>();
  const beta = config.parameters.desk.hot_desk_score.noise_scale;

  const busy = new Map<string, number>(); // target or perch key → busy until
  const free = (k: string, t: number) => (busy.get(k) ?? -Infinity) <= t;
  const perches = new Map<string, Pt[]>();
  for (const iv of ivs) {
    const g = actors[iv.id].agenda[iv.gi];
    const own = owned.get(iv.id);
    if (own) { g.target = own.id; continue; }
    let desk: Target | undefined;
    if (hot) {
      let best = -Infinity;
      for (const t of deskOf(iv.room.id)) {
        if (!free(t.id, iv.start)) continue;
        // Gumbel(0, β) noise: −β ln(−ln U), U ∈ (0, 1). Arg-max of score + noise = a logit choice among the free desks.
        const v = (score.get(t.id) ?? 0) - beta * Math.log(-Math.log(gen.float() + 2 ** -25));
        if (v > best) { best = v; desk = t; }
      }
    }
    const pick = (ts: Target[]) => ts.find((t) => free(t.id, iv.start));
    const ownRoom = plan.targets.filter((t) => t.room === iv.room.id);
    const touch = desk ? undefined : pick(ownRoom.filter((t) => t.assignment === 'shared')) ?? pick(plan.targets.filter((t) => t.assignment === 'shared' && officeRooms.has(t.room)));
    const t = desk ?? touch;
    if (t) { g.target = t.id; busy.set(t.id, iv.end); }
    else {
      if (!perches.has(iv.room.id)) perches.set(iv.room.id, perchPoints(plan, iv.room));
      const pts = perches.get(iv.room.id)!;
      const k = pts.findIndex((_, i) => free(`${iv.room.id}#${i}`, iv.start));
      const p = k >= 0 ? pts[k] : centroid(iv.room.polygon);
      if (k >= 0) busy.set(`${iv.room.id}#${k}`, iv.end);
      delete g.target;
      g.level = iv.room.level; g.point = [p[0], p[1]]; g.posture = 'sitting';
    }
    if (!desk) warnings.push(`W_NO_DESK actor ${iv.id} rooms/${iv.room.id} t=${iv.start}: present without a free desk → ${t ? `touchdown ${t.id}` : 'perch in the anchor room'}`);
  }
}

/**
 * Points in a room clear of its targets and of blocking elements, on a lattice denser than the targets (A). Passable
 * elements are ignored (§8; owner 2026-10-20, elements); a blocking segment keeps the same clearance as a polygon edge (A).
 */
function perchPoints(plan: Plan, r: Room): Pt[] {
  const ts = plan.targets.filter((t) => t.room === r.id).map((t) => t.point);
  const obs = plan.obstacles.filter((o) => o.level === r.level && isBlocking(o));
  const clear = (p: Pt) => obs.every((o) => o.polygon
    ? !pointInPolygon(p, o.polygon) && edges(o.polygon).every((e) => distPointSeg(p, e) >= PERCH_CLEAR_M)
    : distPointSeg(p, o.segment!) >= PERCH_CLEAR_M);
  return hexLattice(r.polygon, 4 * (ts.length + 4)).filter((p) => ts.every((q) => dist(p, q) >= PERCH_CLEAR_M) && clear(p));
}

/**
 * Where a visitor waits (§2.1 `visitor.wait_s`): a `waiting-area` zone where drawn (its centroid, standing), else a free-standing
 * seat target in a lobby, else the centroid of the lobby on the counter's level, else of the reception room (A).
 */
function waitPlace(plan: Plan, counter: Target): Goal {
  const zone = plan.zones.find((z) => z.tag === 'waiting-area' && z.level === counter.level) ?? plan.zones.find((z) => z.tag === 'waiting-area');
  if (zone) { const c = centroid(zone.polygon); return { level: zone.level, point: [c[0], c[1]], posture: 'standing' }; }
  const lobbies = plan.rooms.filter((r) => r.tag === 'lobby');
  const seat = plan.targets.find((t) => t.type === 'seat' && lobbies.some((r) => r.id === t.room));
  if (seat) return { target: seat.id, posture: 'sitting' };
  const room = lobbies.find((r) => r.level === counter.level) ?? lobbies[0] ?? plan.rooms.find((r) => r.id === counter.room)!;
  const c = centroid(room.polygon);
  return { level: room.level, point: [c[0], c[1]], posture: 'standing' };
}

/** Integer hour instants h with hour0 ≤ h ≤ hour1 (the window start counts as its floor hour). */
function hourInstants(sc: Scenario): number[] {
  const out: number[] = [];
  for (let h = Math.floor(sc.hour0); h <= sc.hour1 + 1e-9; h++) out.push(h);
  return out;
}

/**
 * Office-anchor population (spec §8, owner 2026-11-03, model fixes §9.1 C4, Q3). Without `scenario.headcount`:
 * P_o = ⌊Σ_r x_r + 0.5⌋, x_r = A_r × ρ_r × k_meas × m_d × k_user × scenarioFactor; with headcount H: P_o = ⌊H ×
 * scenarioFactor + 0.5⌋ over the design population w_r = A_r × ρ_r × k_user (k_meas, hybrid and m_d unused). Rooms get the
 * largest-remainder share of P_o; equal remainders (to 1e-3, A) go by the room's draw on the "headcount" sub-stream (§5;
 * one draw per office anchor room in plan order), then plan order. Presence at hour h is `allocate` of pop_r × s(h) ÷ s_max,
 * s_max = the largest office schedule fraction at the window's hour instants with headcount, 1 without (D).
 * Returns anchor index → population, and s_max.
 */
function officePopulation(anchors: Room[], config: RunConfig, hours: number[]): { pop: Map<number, number>; sMax: number } {
  const idx = anchors.map((r, i) => (isOfficeAnchor(r) ? i : -1)).filter((i) => i >= 0);
  const pop = new Map<number, number>();
  if (!idx.length) return { pop, sMax: 1 };
  const H = config.scenario.headcount;
  const draws = hashedStream(config.run.seed, 'headcount');
  const u = idx.map(() => draws.float());
  const w = idx.map((i) => { const r = anchors[i]; const base = r.area_m2 * density(r) * (config.occupancy.k_user[r.id] ?? 1); return H === undefined ? base * kMeas(r, config) * scenarioFactor(config) : base; });
  const total = H === undefined ? Math.floor(w.reduce((s, v) => s + v, 0) + 0.5) : Math.floor(H * scenarioFactor(config) + 0.5);
  largestRemainder(total, w, u).forEach((n, k) => pop.set(idx[k], n));
  let sMax = 1;
  if (H !== undefined) {
    sMax = Math.max(...idx.flatMap((i) => hours.map((h) => fraction(config, anchors[i].tag, h))));
    if (!(sMax > 0)) sMax = 1; // an office schedule that is 0 all window: nobody comes in (A)
  }
  return { pop, sMax };
}

/** Largest-remainder split of `total` by weights w; ties (remainders equal to 1e-3, A) by the draw u, then index. */
function largestRemainder(total: number, w: number[], u: number[]): number[] {
  const S = w.reduce((s, v) => s + v, 0);
  if (!(S > 0) || total <= 0) return w.map(() => 0);
  const q = w.map((v) => (total * v) / S);
  const base = q.map((v) => Math.floor(v + 1e-9));
  let left = total - base.reduce((s, v) => s + v, 0);
  const key = q.map((v, i) => Math.round((v - base[i]) * 1e3));
  const order = q.map((_, i) => i).sort((a, b) => key[b] - key[a] || u[a] - u[b] || a - b);
  for (const i of order) { if (left <= 0) break; base[i]++; left--; }
  return base;
}

/** Largest-remainder allocation of round(Σ x) across rooms, capped at each room's population. */
function allocate(x: number[], cap: number[]): number[] {
  const total = Math.round(x.reduce((s, v) => s + v, 0) + 1e-9);
  const base = x.map((v, i) => Math.min(cap[i], Math.floor(v + 1e-9)));
  let left = total - base.reduce((s, v) => s + v, 0);
  const order = x.map((v, i) => [v - Math.floor(v + 1e-9), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) { if (left <= 0) break; if (base[i] < cap[i]) { base[i]++; left--; } }
  return base;
}

function permutation(n: number, rng: Xoshiro128): number[] {
  const p = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng.float() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  return p;
}

function sample(pool: number[], k: number, rng: Xoshiro128): number[] {
  const p = [...pool], out: number[] = [];
  for (let i = 0; i < k; i++) out.push(p.splice(Math.floor(rng.float() * p.length), 1)[0]);
  return out.sort((a, b) => a - b);
}

/** Maximal runs of hour-instant indices where the actor is present. */
function presenceIntervals(present: boolean[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < present.length; i++) {
    if (!present[i]) continue;
    let j = i;
    while (j + 1 < present.length && present[j + 1]) j++;
    out.push([i, j]); i = j;
  }
  return out;
}

/**
 * Agenda from presence intervals: arrive in the hour before the first present instant (t = 0 when that is the window
 * start), dwell at the anchor target until a departure drawn in the hour after the last present instant, exit, re-enter.
 * An actor still present at the last instant stays (depart = false).
 */
function buildAgenda(target: string, intervals: [number, number][], hours: number[], config: RunConfig, arr: Xoshiro128): { arrive_s: number; agenda: Goal[]; depart: boolean } {
  const agenda: Goal[] = [];
  const last = hours.length - 1;
  let arrive_s = 0;
  intervals.forEach(([a, b], k) => {
    const arrive = Math.max(0, a === 0 ? 0 : hourToSim(config, hours[a] - 1 + arr.float()));
    if (k === 0) arrive_s = arrive; else agenda.push({ exit: true, until_s: arrive });
    if (b === last) agenda.push({ target });
    else agenda.push({ target, until_s: hourToSim(config, hours[b] + arr.float()) });
  });
  return { arrive_s, agenda, depart: agenda.length > 0 && agenda[agenda.length - 1].until_s !== undefined };
}

/** Whether a generated actor is inside the building at sim time t (walks the until_s / exit chain). */
export function presentAt(a: ScriptedActor, t: number): boolean {
  if (t < a.arrive_s) return false;
  for (const g of a.agenda) {
    if (g.activity !== undefined) continue; // a residential trip stays in the building (§9)
    if (g.exit) { if (t < (g.until_s ?? Infinity)) return false; continue; }
    if (g.until_s === undefined || t < g.until_s) return true;
  }
  return false;
}

function drawEntrance(sc: Scenario, arr: Xoshiro128, ok?: Set<string>): string {
  // §11.8 W5 occupant entrance reach: renormalise over the entrances that reach the anchor; identical draw when every entrance reaches it.
  const narrow = !!ok && sc.shares.some((s) => ok.has(s.entrance.id) && s.share > 0) && sc.shares.some((s) => !ok.has(s.entrance.id));
  const shares = narrow ? sc.shares.filter((s) => ok!.has(s.entrance.id)) : sc.shares;
  let u = narrow ? arr.float() * shares.reduce((t, s) => t + s.share, 0) : arr.float();
  for (const { entrance, share } of shares) { u -= share; if (u < 0) return entrance.id; }
  return shares[shares.length - 1].entrance.id;
}

function publicPoint(plan: Plan): Goal | null {
  const r: Room | undefined = plan.rooms.find((r) => r.access === 'public' && !r.is_circulation) ?? plan.rooms.find((r) => r.access === 'public');
  if (!r) return null;
  const c = r.polygon.reduce((s, p) => [s[0] + p[0] / r.polygon.length, s[1] + p[1] / r.polygon.length], [0, 0]);
  return { level: r.level, point: [c[0], c[1]] };
}
