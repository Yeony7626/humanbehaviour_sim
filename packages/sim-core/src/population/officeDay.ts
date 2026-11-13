import type { RunConfig, ScriptedActor } from '../config';
import type { Plan } from '../plan/schema';
import { hashedStream } from '../rng';

export interface OfficeDaySchedule {
  arrival_clock_s: number; work_s: number; lunch_s: number;
  lunch_start_clock_s: number; lunch_end_clock_s: number; departure_clock_s: number;
  lunch_location_u: number;
}

/** Legacy reception staff have no anchor; appended public staff always carry their public-room anchor. */
export function isBoundedOfficeEmployee(plan: Plan, config: RunConfig, actor: ScriptedActor): boolean {
  if (!config.parameters.office_day || config.population.actors.length) return false;
  const office = (r: Plan['rooms'][number]) => r.tag === 'open-plan' || r.tag === 'cellular';
  return actor.role === 'occupant' ? plan.rooms.some(r => r.id === actor.anchor && office(r))
    : actor.role === 'staff' && actor.anchor === undefined && plan.rooms.some(office);
}

/** Construction-only paired draws; independent of the recording window and runtime streams. */
export function officeDaySchedule(config: RunConfig, actorId: number): OfficeDaySchedule | null {
  const d = config.parameters.office_day;
  if (!d) return null;
  const rng = hashedStream(config.run.seed, `office-day:${actorId}`);
  const band = rng.float(), position = rng.float(), work = rng.float(), lunch = rng.float(), location = rng.float();
  const [a0, a1] = d.arrival_window_s, [r0, r1] = d.rush_window_s;
  const [lo, hi] = band < d.rush_share ? [r0, r1] : band < d.rush_share + (1 - d.rush_share) / 2 ? [a0, r0] : [r1, a1];
  const arrival_clock_s = lo + position * (hi - lo);
  const work_s = d.work_s[0] + work * (d.work_s[1] - d.work_s[0]);
  const lunch_s = d.lunch_s[0] + lunch * (d.lunch_s[1] - d.lunch_s[0]);
  const lunch_start_clock_s = arrival_clock_s + work_s / 2;
  return { arrival_clock_s, work_s, lunch_s, lunch_start_clock_s, lunch_end_clock_s: lunch_start_clock_s + lunch_s,
    departure_clock_s: arrival_clock_s + work_s + lunch_s, lunch_location_u: location };
}
