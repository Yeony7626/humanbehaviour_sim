// Desk policy (owner 2026-10-20; spec §2.5 `occupancy.desk_policy`, §2.1 `desk.hot_desk_score`, §8 desk assignment).
// Coding-agent test, not a gate file.
import { describe, expect, it } from 'vitest';
import { configHash, createStreams, generatePopulation, presentAt, resolveConfig, type DeskPolicy, type Plan, type ScriptedActor } from '../src/index';
import { exteriorDistance, hotDeskScores } from '../src/population/deskScore';
import { isOfficeAnchor } from '../src/population/occupancy';
import type { Room } from '../src/plan/schema';
import { load, raw } from './fixtures';

const arch = load(raw('arch540-b-open-benching'));
const office = raw('office-floor');
const officePlan = load(office);

function population(plan: Plan, policy: DeskPolicy | undefined, seed = 1, k_meas = 1, extra: object = {}) {
  const config = resolveConfig({ preset: 'office', run: { seed, walk_cell_m: 0.25 }, occupancy: { k_meas: { default: k_meas, peak: k_meas }, ...(policy ? { desk_policy: policy } : {}), ...extra } });
  return generatePopulation(plan, config, createStreams(seed));
}

/** Presence intervals [start, end) at each target, per occupant. */
function holds(actors: ScriptedActor[]) {
  const out: { id: number; target: string; t0: number; t1: number }[] = [];
  actors.forEach((a, id) => {
    if (a.role !== 'occupant') return;
    let s = a.arrive_s;
    for (const g of a.agenda) {
      if (g.exit) { s = g.until_s ?? Infinity; continue; }
      const e = g.until_s ?? Infinity;
      if (g.target) out.push({ id, target: g.target, t0: s, t1: e });
      s = e;
    }
  });
  return out;
}

const deskAt = (a: ScriptedActor, t: number) => {
  if (!presentAt(a, t)) return undefined;
  let s = a.arrive_s;
  for (const g of a.agenda) { if (g.exit) { s = g.until_s ?? Infinity; continue; } const e = g.until_s ?? Infinity; if (t >= s && t < e) return g.target; s = e; }
  return undefined;
};

function neverShared(actors: ScriptedActor[]) {
  const h = holds(actors);
  for (const a of h) for (const b of h) if (a.id < b.id && a.target === b.target) expect(a.t0 < b.t1 && b.t0 < a.t1, `${a.target} actors ${a.id} ${b.id}`).toBe(false);
}

describe('desk policy', () => {
  it('config.desk_policy_defaults_to_assigned_and_rejects_unknown', () => {
    expect(resolveConfig({ run: { seed: 1 } }).occupancy.desk_policy).toBe('assigned');
    expect(() => resolveConfig({ run: { seed: 1 }, occupancy: { desk_policy: 'random' as DeskPolicy } })).toThrow(RangeError);
    // An explicit default is the same config as an omitted one; hot-desk is a different config (cache key, run set).
    expect(configHash(resolveConfig({ run: { seed: 1 }, occupancy: { desk_policy: 'assigned' } }))).toBe(configHash(resolveConfig({ run: { seed: 1 } })));
    expect(configHash(resolveConfig({ run: { seed: 1 }, occupancy: { desk_policy: 'hot-desk' } }))).not.toBe(configHash(resolveConfig({ run: { seed: 1 } })));
  });

  it('assigned.one_own_desk_all_day_never_shared', () => {
    const pop = population(arch, undefined);
    neverShared(pop.actors);
    const occ = pop.actors.filter((a) => a.role === 'occupant' && a.agenda.length);
    const desks = new Set<string>();
    for (const a of occ) {
      const own = new Set(a.agenda.filter((g) => !g.exit).map((g) => g.target));
      expect(own.size).toBe(1); // the same desk for every presence interval, an out-of-building lunch included
      const d = [...own][0]!;
      expect(desks.has(d)).toBe(false); // no two occupants own one desk
      desks.add(d);
    }
    expect(pop.warnings.filter((w) => w.startsWith('W_NO_DESK'))).toHaveLength(0); // 268 desks for 268 people
  });

  it('assigned.morning_arrivals_scattered_not_in_tracing_order', () => {
    // The old rule gave each arrival the lowest free desk: at 08:00 the desks in use were a prefix of the tracing order.
    const pop = population(arch, 'assigned');
    for (const r of arch.rooms.filter(isOfficeAnchor)) {
      const ds = arch.targets.filter((t) => t.room === r.id && t.assignment === 'assigned');
      if (ds.length < 30) continue;
      const used = new Set(pop.actors.map((a) => deskAt(a, 3600)).filter(Boolean));
      const idx = ds.map((d, i) => (used.has(d.id) ? i : -1)).filter((i) => i >= 0);
      expect(idx.length).toBeGreaterThan(5);
      expect(Math.max(...idx)).toBeGreaterThan(idx.length + 5); // not a prefix
      const mean = idx.reduce((s, v) => s + v, 0) / idx.length;
      expect(Math.abs(mean - (ds.length - 1) / 2)).toBeLessThan(ds.length / 6); // spread over the whole room
    }
  });

  it('assigned.deterministic_by_seed', () => {
    const own = (seed: number) => population(arch, 'assigned', seed).actors.map((a) => a.agenda.find((g) => !g.exit)?.target ?? '').join(',');
    expect(own(1)).toBe(own(1));
    expect(own(1)).not.toBe(own(2));
  });

  it('assigned.overflow_without_own_desk_is_logged', () => {
    // office-floor meta.p3: P = 20 over 11 desks (18 ever present): 11 own a desk, the rest perch, each interval logged.
    const pop = population(officePlan, 'assigned', 1, 1, { k_user: office.meta.p3.k_user });
    neverShared(pop.actors);
    const owners = pop.actors.filter((a) => a.role === 'occupant' && a.agenda.some((g) => g.target && officePlan.targets.find((t) => t.id === g.target)?.type === 'desk'));
    expect(owners).toHaveLength(11);
    expect(pop.warnings.filter((w) => w.startsWith('W_NO_DESK')).length).toBeGreaterThanOrEqual(7);
  });

  it('hot_desk.never_shared_and_early_arrivals_take_preferred_desks', () => {
    const pop = population(arch, 'hot-desk', 1, 0.41);
    neverShared(pop.actors);
    const score = hotDeskScores(arch, arch.rooms.filter(isOfficeAnchor), resolveConfig({ run: { seed: 1 } }).parameters.desk.hot_desk_score);
    const desks = arch.targets.filter((t) => t.assignment === 'assigned' && score.has(t.id));
    const used = new Set(holds(pop.actors).map((h) => h.target));
    const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;
    const taken = desks.filter((d) => used.has(d.id)).map((d) => score.get(d.id)!), empty = desks.filter((d) => !used.has(d.id)).map((d) => score.get(d.id)!);
    expect(empty.length).toBeGreaterThan(100); // partial occupancy: leftover desks stay empty
    expect(mean(taken)).toBeGreaterThan(mean(empty) + 0.3);
    // Against "assigned" at the same occupancy (presence differs only by lunch draws downstream of the desk draws).
    const asg = population(arch, 'assigned', 1, 0.41);
    const assignedTaken = desks.filter((d) => new Set(holds(asg.actors).map((h) => h.target)).has(d.id)).map((d) => score.get(d.id)!);
    expect(mean(taken)).toBeGreaterThan(mean(assignedTaken) + 0.2);
  });

  it('hot_desk.deterministic_by_seed', () => {
    const run = (seed: number) => JSON.stringify(population(arch, 'hot-desk', seed, 0.41).actors);
    expect(run(3)).toBe(run(3));
    expect(run(3)).not.toBe(run(4));
  });

  it('score.exterior_ignores_enclosed_gaps', () => {
    // Two 10 × 10 rooms with a 1 m undrawn gap between them (x 10–11): the gap is enclosed (closed at 2 × 1 m), so a point
    // beside it is far from the exterior; a point near the outer wall is near it.
    const sq = (x0: number, x1: number): Room => ({ id: `r${x0}`, level: 'L', polygon: [[x0, 0], [x1, 0], [x1, 10], [x0, 10]] } as Room);
    const d = exteriorDistance([sq(0, 10), sq(11, 21)]);
    expect(d([1, 5])).toBeLessThan(3);
    expect(d([9.5, 5])).toBeGreaterThan(4);
    expect(d([9.5, 5])).toBeGreaterThan(d([1, 5]) + 3);
  });
});
