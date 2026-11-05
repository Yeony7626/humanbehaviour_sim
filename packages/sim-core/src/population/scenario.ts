// Scenario resolution (spec §2.4): window hours, levels in the run, effective entrance arrival shares.
import type { RunConfig } from '../config';
import type { Entrance, Plan, Room } from '../plan/schema';
import { MIXED_USE_ENTRANCE_SHARE, splitPromotedShares } from './presets';

export interface Scenario {
  /** Clock hour (0–23, may exceed 23 across midnight) at sim time 0, and the inclusive last hour instant of the window. */
  hour0: number; hour1: number;
  /** Rooms that generate population (levels_in_run filter; all levels when empty). */
  rooms: Room[];
  /** Entrance → arrival share, summing to 1. */
  shares: { entrance: Entrance; share: number }[];
}

export const clockToSim = (config: RunConfig, clock_s: number) => clock_s - config.scenario.window.start_s;
export const hourToSim = (config: RunConfig, hour: number) => hour * 3600 - config.scenario.window.start_s;

/** Arrival shares in priority order: scenario override > run-preset split of promoted entrances > mixed-use kind shares > plan values. */
export function arrivalShares(plan: Plan, config: RunConfig): { entrance: Entrance; share: number }[] {
  const es = plan.entrances;
  if (!es.length) throw new RangeError('plan has no entrances');
  const over = config.scenario.arrival_share;
  let shares: number[];
  if (Object.keys(over).length) {
    for (const id of Object.keys(over)) if (!es.some((e) => e.id === id)) throw new RangeError(`scenario.arrival_share: entrance ${id} not in plan`);
    shares = es.map((e) => over[e.id] ?? 0);
  } else if (es.every((e) => e.auto_generated)) {
    shares = splitPromotedShares(es.map((e) => e.kind as 'stair' | 'elevator'), config.parameters.vertical.stair_share.up['1'] ?? 0.5);
  } else if (config.preset === 'mixed-use' && es.every((e) => MIXED_USE_ENTRANCE_SHARE[e.kind] !== undefined)) {
    // A kind's share is spread over the entrances of that kind present, then the kinds present are renormalised (owner
    // 2026-11-04, whole-building Snowdon, §11.8 W5 / WB2: a building with street entrances only keeps preset "mixed-use"). With
    // one entrance per kind and the three kinds present this is today's value, bit for bit.
    const n = (k: string) => es.filter((e) => e.kind === k).length;
    shares = es.map((e) => MIXED_USE_ENTRANCE_SHARE[e.kind] / n(e.kind));
    const kinds = shares.reduce((s, x) => s + x, 0);
    if (kinds > 0 && Math.abs(kinds - 1) > 1e-6) shares = shares.map((x) => x / kinds);
  } else {
    shares = es.map((e) => e.arrival_share);
  }
  const sum = shares.reduce((s, x) => s + x, 0);
  if (!(sum > 0) || Math.abs(sum - 1) > 1e-6) throw new RangeError(`arrival shares sum to ${sum}, not 1`);
  return es.map((entrance, i) => ({ entrance, share: shares[i] / sum }));
}

export function resolveScenario(plan: Plan, config: RunConfig): Scenario {
  const { window: win, levels_in_run } = config.scenario;
  if (!(win.end_s > win.start_s)) throw new RangeError('scenario.window must have end_s > start_s');
  for (const id of levels_in_run) if (!plan.levels.some((l) => l.id === id)) throw new RangeError(`scenario.levels_in_run: level ${id} not in plan`);
  const rooms = levels_in_run.length ? plan.rooms.filter((r) => levels_in_run.includes(r.level)) : plan.rooms;
  const duration = config.run.duration_s ?? win.end_s - win.start_s;
  return {
    hour0: win.start_s / 3600, hour1: (win.start_s + duration) / 3600,
    rooms, shares: arrivalShares(plan, config),
  };
}
