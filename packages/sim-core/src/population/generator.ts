// Population generator (spec §8, §2.2–2.4, §9 v1 meeting rule). Emits the Phase 2 `ScriptedActor` shape plus planned events.
// Draws: `generator` stream for ranks, hosts, impairment, meetings; `arrivals` stream for entrance choice and arrival /
// departure instants — all in actor-id order.
import type { Goal, Profile, RunConfig, ScriptedActor } from '../config';
import type { PlannedEvent } from '../events/types';
import type { Plan, Room } from '../plan/schema';
import type { Streams, Xoshiro128 } from '../rng';
import { anchorPopulation, expectedOccupancy, isAnchor } from './occupancy';
import { clockToSim, hourToSim, resolveScenario, type Scenario } from './scenario';

export const VISIT_DWELL_S = 1800; // A: a visitor stands at the host's desk for 30 min

export interface Population { actors: ScriptedActor[]; events: PlannedEvent[]; warnings: string[] }

export function generatePopulation(plan: Plan, config: RunConfig, streams: Streams): Population {
  const warnings: string[] = [];
  const sc = resolveScenario(plan, config);
  const gen = streams.generator, arr = streams.arrivals;
  const profile = (role: Profile['role']) => config.profiles.find((p) => p.role === role);
  const occ = profile('occupant') ?? { share: 1, access: 'occupant', mobility: { impaired_share: 0 }, host_required: false } as Profile;
  const anchors = sc.rooms.filter(isAnchor);
  const hours = hourInstants(sc);

  // Presence per anchor room per hour instant: round the summed formula, then largest remainder across rooms (§8).
  const pop = anchors.map((r) => anchorPopulation(r, config));
  const present = hours.map((h) => allocate(anchors.map((r, i) => Math.min(pop[i], expectedOccupancy(r, config, h))), pop));

  const actors: ScriptedActor[] = [];
  anchors.forEach((r, ri) => {
    const targets = plan.targets.filter((t) => t.room === r.id && t.assignment === 'assigned').concat(plan.targets.filter((t) => t.room === r.id && t.assignment !== 'assigned'));
    if (!targets.length) { if (pop[ri] > 0) warnings.push(`W_NO_TARGETS rooms/${r.id}: anchor room without targets — population skipped`); return; }
    if (pop[ri] > targets.length) warnings.push(`W_TARGETS_SHARED rooms/${r.id}: ${pop[ri]} actors over ${targets.length} targets`);
    const ranks = permutation(pop[ri], gen);
    for (let i = 0; i < pop[ri]; i++) {
      const sched = presenceIntervals(hours.map((_, hi) => ranks[i] < present[hi][ri]));
      const { arrive_s, agenda, depart } = buildAgenda(targets[i % targets.length].id, sched, hours, config, arr);
      // Never present in the window (rank ≥ max presence): still part of the population P, arrives after the run ends.
      actors.push({
        role: 'occupant', arrive_s: agenda.length ? arrive_s : (sc.hour1 - sc.hour0) * 3600 + config.run.dt_s, entrance: drawEntrance(sc, arr), agenda, depart, anchor: r.id,
        impaired: gen.float() < occ.mobility.impaired_share, access: r.tag === 'unit' ? 'invited' : occ.access,
      });
    }
  });
  const P = actors.length;

  // Visitors (§2.2): reception first (access public → invited), then the host's desk, then leave.
  const vis = profile('visitor');
  const counter = plan.targets.find((t) => t.type === 'counter' && plan.rooms.find((r) => r.id === t.room)?.tag === 'reception');
  const nVisitors = vis && vis.share > 0 && P > 0 ? Math.round((P * vis.share) / occ.share) : 0;
  // Hosts: occupants present at some point in the window (an empty agenda = never present, no desk to visit).
  const hosts = actors.filter((a) => a.agenda.length > 0);
  if (nVisitors && !counter) warnings.push('W_NO_RECEPTION: visitors skipped — no counter target in a reception room');
  else if (nVisitors && !hosts.length) warnings.push('W_NO_HOST: visitors skipped — no occupant present in the window');
  else for (let i = 0; i < nVisitors; i++) {
    const host = hosts[Math.floor(gen.float() * hosts.length)];
    const arrive_s = arr.float() * Math.max(0, (sc.hour1 - sc.hour0) * 3600 - VISIT_DWELL_S - 600);
    actors.push({
      role: 'visitor', arrive_s, entrance: drawEntrance(sc, arr),
      agenda: [{ target: counter!.id }, { target: host.agenda[0].target, posture: 'standing', dwell_s: VISIT_DWELL_S }],
      depart: true, impaired: gen.float() < vis!.mobility.impaired_share, access: vis!.access,
    });
  }

  // Staff (A): present all day at the reception counter (or the first public room), standing.
  const staff = profile('staff');
  const nStaff = staff && staff.share > 0 && P > 0 ? Math.round((P * staff.share) / occ.share) : 0;
  const post = counter ? { target: counter.id } : publicPoint(plan);
  for (let i = 0; i < nStaff && post; i++)
    actors.push({ role: 'staff', arrive_s: 0, entrance: drawEntrance(sc, arr), agenda: [{ ...post, posture: 'standing' }], depart: false, impaired: gen.float() < staff!.mobility.impaired_share, access: staff!.access });

  // Meetings (§2.1 S16): one random in the window, one fixed; 3–7 occupants present at that hour, nearest free meeting room.
  const events: PlannedEvent[] = [];
  const m = config.parameters.meeting;
  if (plan.rooms.some((r) => r.tag === 'meeting') && P >= 3) {
    const times = [m.random_window[0] + gen.float() * (m.random_window[1] - m.random_window[0]), m.fixed_s];
    for (const clock of times) {
      const t = clockToSim(config, clock);
      if (t < 0 || t + m.duration_s > (sc.hour1 - sc.hour0) * 3600) continue;
      const pool = actors.map((_, id) => id).filter((id) => id < P && presentAt(actors[id], t) && presentAt(actors[id], t + m.duration_s));
      const size = Math.min(pool.length, m.size[0] + Math.floor(gen.float() * (m.size[1] - m.size[0] + 1)));
      if (size < m.size[0]) { warnings.push(`W_MEETING_SKIPPED at ${clock}s: ${pool.length} occupants present`); continue; }
      const participants = sample(pool, size, gen);
      events.push({ kind: 'meeting', participants, t_start_s: t, duration_s: m.duration_s, space: { tag: 'meeting', capacity: size, nearest_to: actors[participants[0]].anchor } });
    }
  }
  return { actors, events, warnings };
}

/** Integer hour instants h with hour0 ≤ h ≤ hour1 (the window start counts as its floor hour). */
function hourInstants(sc: Scenario): number[] {
  const out: number[] = [];
  for (let h = Math.floor(sc.hour0); h <= sc.hour1 + 1e-9; h++) out.push(h);
  return out;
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
    if (g.exit) { if (t < (g.until_s ?? Infinity)) return false; continue; }
    if (g.until_s === undefined || t < g.until_s) return true;
  }
  return false;
}

function drawEntrance(sc: Scenario, arr: Xoshiro128): string {
  let u = arr.float();
  for (const { entrance, share } of sc.shares) { u -= share; if (u < 0) return entrance.id; }
  return sc.shares[sc.shares.length - 1].entrance.id;
}

function publicPoint(plan: Plan): Goal | null {
  const r: Room | undefined = plan.rooms.find((r) => r.access === 'public' && !r.is_circulation) ?? plan.rooms.find((r) => r.access === 'public');
  if (!r) return null;
  const c = r.polygon.reduce((s, p) => [s[0] + p[0] / r.polygon.length, s[1] + p[1] / r.polygon.length], [0, 0]);
  return { level: r.level, point: [c[0], c[1]] };
}
