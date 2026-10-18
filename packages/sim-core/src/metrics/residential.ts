// Residential simulated metrics (spec §11): Lift AWT = mean elevator wait, benchmark 25–42 s (S12).
import type { Plan } from '../plan/schema';
import type { EventRecord } from '../record/events';
import { queueWait } from './simulated';

/** Queue keys of every elevator stop: `${link id}:${level}` (as the elevator model names them, movement/elevator.ts). */
export function liftStopKeys(plan: Plan): Set<string> {
  return new Set(plan.vertical_links.filter((v) => v.type === 'elevator').flatMap((v) => v.stops.map((s) => `${v.id}:${s.level}`)));
}

/** Lift AWT [s] = mean `t_served − t_join` over elevator-stop queue records, in log order; undefined with no lift waits. */
export function liftAwt(plan: Plan, events: readonly EventRecord[]): number | undefined {
  const keys = liftStopKeys(plan);
  return queueWait(events, (q) => keys.has(q.queue))?.mean;
}
