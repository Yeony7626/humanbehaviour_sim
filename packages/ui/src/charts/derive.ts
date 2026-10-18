// Chart inputs derived from the event log (spec §10 records) — pure functions, no React.
import type { EventRecord, Plan } from '@behavior-sim/sim-core';
import type { Series } from './LineChart';

const grid = (t1: number, every: number) => Array.from({ length: Math.floor(t1 / every) + 1 }, (_, i) => i * every);

/** Peak queue length per queue (door, stair, lift stop, service point) in each window of `every` s, from `queue`
 *  records: the most people waiting at once (t_join ≤ t < t_served) at any time in the window. */
export function queueSeries(events: readonly EventRecord[], t1: number, every = 300): { times: number[]; series: Series[] } {
  const times = grid(t1, every), by = new Map<string, [number, number][]>();
  for (const e of events) if (e.kind === 'queue') (by.get(e.queue) ?? by.set(e.queue, []).get(e.queue)!).push([e.t_join, e.t_served]);
  const series: Series[] = [];
  for (const [name, waits] of by) {
    const pts: [number, number][] = waits.flatMap(([a, b]) => [[a, 1], [b, -1]] as [number, number][]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const values = new Array(times.length).fill(0);
    let n = 0;
    for (const [t, d] of pts) {
      const i = Math.min(times.length - 1, Math.floor(t / every));
      n += d;
      if (n > values[i]) values[i] = n;
    }
    // a wait spanning whole windows keeps them at ≥ its level
    for (const [a, b] of waits) for (let i = Math.floor(a / every) + 1; i < Math.min(times.length, Math.ceil(b / every)); i++) values[i] = Math.max(values[i], 1);
    series.push({ name, values });
  }
  return { times, series };
}

/** Door crossings per door in windows of `every` s (spec §11 throughput uses 10-min windows). */
export function doorSeries(events: readonly EventRecord[], t1: number, every = 600): { times: number[]; series: Series[] } {
  const times = grid(t1, every), by = new Map<string, number[]>();
  for (const e of events) {
    if (e.kind !== 'door_crossing') continue;
    const v = by.get(e.door) ?? new Array(times.length).fill(0);
    v[Math.min(times.length - 1, Math.floor(e.t / every))]++;
    by.set(e.door, v);
  }
  return { times, series: [...by.entries()].map(([name, values]) => ({ name, values })) };
}

/** Encounters started per hour by kind. */
export function encountersPerHour(events: readonly EventRecord[], t1: number, kinds: readonly string[]): { times: number[]; counts: Record<string, number[]> } {
  const times = grid(Math.max(0, t1 - 1e-9), 3600), counts: Record<string, number[]> = {};
  for (const k of kinds) counts[k] = new Array(times.length).fill(0);
  for (const e of events) if (e.kind === 'encounter' && counts[e.encounter]) counts[e.encounter][Math.min(times.length - 1, Math.floor(e.t0 / 3600))]++;
  return { times, counts };
}

export interface DwellStat { tag: string; n: number; p25: number; median: number; p75: number; mean: number }

const q = (s: number[], p: number) => s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];

/** Dwell durations per programme tag (spec §11 "dwell distribution per programme"); open-ended dwells to the run end are included. */
export function dwellByTag(events: readonly EventRecord[], plan: Plan): DwellStat[] {
  const tagOf = new Map(plan.rooms.map((r) => [r.id, r.tag]));
  const by = new Map<string, number[]>();
  for (const e of events) {
    if (e.kind !== 'dwell') continue;
    const tag = tagOf.get(e.room) ?? 'other', d = e.t1 - e.t0;
    if (!(d > 0)) continue;
    (by.get(tag) ?? by.set(tag, []).get(tag)!).push(d);
  }
  return [...by.entries()].map(([tag, v]) => {
    v.sort((a, b) => a - b);
    return { tag, n: v.length, p25: q(v, 0.25), median: q(v, 0.5), p75: q(v, 0.75), mean: v.reduce((s, x) => s + x, 0) / v.length };
  }).sort((a, b) => b.median - a.median);
}
