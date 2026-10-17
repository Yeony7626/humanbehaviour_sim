// Dwell (spec §2.1 dwell_per_visit): seconds per visit by room tag; a goal's dwell_s overrides. Constant in Phase 2 (A).
import type { Goal, RunConfig } from '../config';
import type { Room, Target } from '../plan/schema';
import type { Posture } from '../config';

export function dwellSeconds(goal: Goal, room: Room | undefined, config: RunConfig): number {
  return goal.dwell_s ?? (room && config.parameters.dwell_per_visit[room.tag]) ?? 0;
}

/** Seated at desk / seat / bed targets, standing elsewhere (D). */
export function postureOf(goal: Goal, target: Target | undefined): Posture {
  return goal.posture ?? (target && (target.type === 'desk' || target.type === 'seat' || target.type === 'bed') ? 'sitting' : 'standing');
}
