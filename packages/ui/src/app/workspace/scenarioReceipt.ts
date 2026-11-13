import type { RunConfig } from '@behavior-sim/sim-core';

const weekdays = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday' };
const clock = (seconds: number) => `${String(Math.floor(seconds / 3600) % 24).padStart(2, '0')}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')}${seconds >= 86400 ? ` (+${Math.floor(seconds / 86400)} day)` : ''}`;
const range = (values: [number, number], unit: number) => values.map(value => Number((value / unit).toFixed(2))).join('–');

/** Profile assumptions are not observed disability identities or proof of accessible geometry. */
export function mobilityLines(config: RunConfig): string[] {
  const profiles = config.profiles ?? [];
  const liftRequired = config.parameters?.vertical?.stair_share.impaired_always_lift;
  const scripted = !!config.population?.actors.length;
  const door = config.parameters?.door;
  const flow = door ? `${Math.min(door.ceiling, door.rate_p_per_m_s)} to ${Math.min(door.ceiling, door.rate_impaired)} people per metre per second` : 'the configured mobility-adjusted doorway rate';
  return [
    scripted ? 'Applied route needs: explicitly scripted people retain their supplied route flags; the generated-population share does not replace them.'
      : `Applied ${liftRequired ? 'step-free route' : 'mobility-flag'} shares: ${profiles.map(profile => `${profile.role} ${Number((100 * profile.mobility.impaired_share).toFixed(2))}%`).join(' · ')}. ${liftRequired ? 'Flagged people require lift routes instead of stairs.' : 'These source flags do not require lift-only routes.'}`,
    'These are scenario assumptions for generated role profiles, not identities or a measured population. Public customers and public-room staff, and additional residential visitors and couriers, are outside this profile-share setting. A step-free requirement does not verify door width, slopes or wheelchair clearance.',
    profiles.some(profile => profile.mobility.impaired_share >= .05)
      ? `The existing door-flow assumption is active: a profile share of 5% or more changes standard doorway flow from ${flow}. Doors whose leaf swings into the path retain their separate rate.`
      : `The existing door-flow assumption changes standard doorway flow from ${flow} when any profile share reaches 5%. It is not active in these applied settings. Doors whose leaf swings into the path retain their separate rate.`,
  ];
}

/** Applied settings, never a claim that the planned lunch/exit was actually observed. */
export function officeDayLines(config: RunConfig): string[] {
  const day = config.parameters?.office_day;
  if (!day || config.population?.actors.length) return ['The observation window is not an individual work shift. Generated schedules can include long presence; the model does not impose an eight-hour workday.'];
  return [
    `Generated office workers, including reception staff: ${range(day.work_s, 3600)} h of work plus ${range(day.lunch_s, 60)} min of lunch. Work includes ordinary office activities, not just time seated at a desk.`,
    `Arrival assumption: ${Number((100 * day.rush_share).toFixed(1))}% arrive during ${day.rush_window_s.map(clock).join('–')}; other arrivals are split equally before and after that rush, within ${day.arrival_window_s.map(clock).join('–')}. These shares are scenario assumptions.`,
    'Each eligible office worker has one planned lunch and a bounded departure time. Other roles and scripted people retain their own schedules. Walking and exit queues can delay the actual exit. A recording that ends first does not establish when the person left.',
  ];
}

/** Only resolved, applied configuration enters this receipt. Draft controls are not evidence. */
export function appliedScenarioLines(config: RunConfig, seeds: readonly number[], completed: number): string[] {
  const s = config.scenario, duration = config.run.duration_s ?? s.window.end_s - s.window.start_s;
  const day = s.day_type === 'weekday' ? weekdays[s.weekday] : s.day_type === 'saturday' ? 'Saturday' : 'Sunday';
  const route = config.population?.actors.length ? 'source individual route flags' : `${config.parameters?.vertical?.stair_share.impaired_always_lift ? 'step-free' : 'mobility-flag'} shares ${config.profiles?.map(profile => `${profile.role} ${Number((profile.mobility.impaired_share * 100).toFixed(2))}%`).join(', ') ?? 'from source'}`;
  return [
    `Applied scenario: ${day} · ${Number((s.occupancy_fraction * 100).toFixed(2))}% attendance · ${config.preset} preset · ${config.occupancy.desk_policy === 'hot-desk' ? 'hot desks' : 'assigned desks'} · ${route}.`,
    `Observation window: ${clock(s.window.start_s)}–${clock(s.window.start_s + duration)} (${Number((duration / 3600).toFixed(3))} h; ${duration} s per run) · walk grid ${config.run.walk_cell_m} m.`,
    `Coverage: ${completed} completed simulated day${completed === 1 ? '' : 's'} of ${seeds.length} requested · seeds ${seeds.join(', ')}. Days are repeated samples of this scenario, not consecutive calendar dates.`,
    ...officeDayLines(config),
    ...mobilityLines(config),
  ];
}
