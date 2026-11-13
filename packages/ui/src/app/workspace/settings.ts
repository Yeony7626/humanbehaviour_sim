import { loadPlan, resolveConfig, type OfficeDayConfig, type PartialRunConfig } from '@behavior-sim/sim-core';
import type { DeskPolicy } from '../../runset/deskPolicy';
import { stressById } from '../../scenario/stress';

export interface WorkspaceSettings { occupancy?: number; weekday?: 'mon' | 'tue' | 'wed' | 'thu' | 'fri'; stepFree?: number }
export interface AppliedSettings { draft: WorkspaceSettings; days: number; deskPolicy: DeskPolicy; stress: string | null }
/** Owner's explicit study assumption, not a core default or a change to scripted/residential schedules. */
export const OFFICE_WORKDAY: OfficeDayConfig = {
  work_s: [27000, 28800], lunch_s: [1800, 3600],
  arrival_window_s: [25200, 34200], rush_window_s: [28800, 30600], rush_share: .7,
};
export function officeWorkdayConfig(source: PartialRunConfig, rawPlan: unknown): PartialRunConfig {
  if (source.parameters?.office_day !== undefined || source.population?.actors?.length) return source;
  const plan = loadPlan(rawPlan);
  if (Array.isArray(plan) || !plan.rooms.some(room => room.tag === 'open-plan' || room.tag === 'cellular')) return source;
  return { ...source, parameters: { ...source.parameters, office_day: structuredClone(OFFICE_WORKDAY) } };
}
/** Only applied controls belong in the URL. Unsaved form edits never change a reload's scenario. */
export function readAppliedSettings(query: URLSearchParams, fallbackDays = 5): AppliedSettings {
  const attendance = query.get('attendance'), occupancy = attendance === null || attendance.trim() === '' ? NaN : Number(attendance);
  const weekday = query.get('weekday'), days = Number(query.get('seeds'));
  const mobility = query.get('stepfree'), stepFree = mobility === null || mobility.trim() === '' ? NaN : Number(mobility);
  return {
    draft: {
      ...(Number.isFinite(occupancy) && occupancy >= 0 && occupancy <= 1 ? { occupancy } : {}),
      ...(Number.isFinite(stepFree) && stepFree >= 0 && stepFree <= 1 ? { stepFree } : {}),
      ...(['mon', 'tue', 'wed', 'thu', 'fri'].includes(weekday ?? '') ? { weekday: weekday as WorkspaceSettings['weekday'] } : {}),
    },
    days: Number.isInteger(days) && days >= 1 && days <= 20 ? days : fallbackDays,
    deskPolicy: query.get('desks') === 'hot-desk' ? 'hot-desk' : 'assigned',
    stress: stressById(query.get('stress'))?.id ?? null,
  };
}
export function writeAppliedSettings(query: URLSearchParams, applied: AppliedSettings): void {
  query.set('seeds', String(applied.days));
  query.set('desks', applied.deskPolicy);
  for (const [key, value] of [['attendance', applied.draft.occupancy], ['weekday', applied.draft.weekday], ['stepfree', applied.draft.stepFree], ['stress', applied.stress]] as const) {
    if (value === undefined || value === null) query.delete(key); else query.set(key, String(value));
  }
}
export function sameAppliedSettings(a: AppliedSettings, b: AppliedSettings): boolean {
  return a.days === b.days && a.deskPolicy === b.deskPolicy && a.stress === b.stress && a.draft.occupancy === b.draft.occupancy && a.draft.weekday === b.draft.weekday && a.draft.stepFree === b.draft.stepFree;
}
/** A draft is applied once, before creating both the replay and multi-day workers. */
export function workspaceConfig(source: PartialRunConfig, draft: WorkspaceSettings): PartialRunConfig {
  if (draft.occupancy !== undefined && (!Number.isFinite(draft.occupancy) || draft.occupancy < 0 || draft.occupancy > 1)) throw new Error('Attendance must be between 0 and 100%.');
  if (draft.stepFree !== undefined && (!Number.isFinite(draft.stepFree) || draft.stepFree < 0 || draft.stepFree > 1)) throw new Error('Step-free share must be between 0 and 100%.');
  const stepFree = source.population?.actors?.length ? undefined : draft.stepFree;
  if (draft.occupancy === undefined && draft.weekday === undefined && stepFree === undefined) return source;
  const resolved = stepFree === undefined ? null : resolveConfig(source);
  return { ...source, ...(resolved ? {
    profiles: resolved.profiles.map(profile => ({ ...profile, mobility: { ...profile.mobility, impaired_share: stepFree! } })),
    parameters: { ...source.parameters, vertical: { ...resolved.parameters.vertical, stair_share: { ...resolved.parameters.vertical.stair_share, impaired_always_lift: true } } },
  } : {}), scenario: { ...source.scenario,
    ...(draft.occupancy !== undefined ? { occupancy_fraction: draft.occupancy } : {}),
    ...(draft.weekday ? { weekday: draft.weekday, day_type: 'weekday' as const } : {}),
  } };
}
