// Event layer types (spec §9). One structure for v1 planned events and rule-triggered spontaneous ones.
import type { ProgrammeTag } from '../plan/schema';

/** Event kinds; the index is the keyframe code. */
export const EVENT_KINDS = ['meeting', 'wc', 'cafe-kitchen', 'print-aux', 'chat', 'amenity', 'parcel-room', 'reception', 'custom', 'lunch', 'visit'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/**
 * Skeleton (planned) events always win over spontaneous ones (§9 conflict rule). Lunch is an intermediate activity (§9), so
 * a skeleton event drops or interrupts it; it ranks above a trip so a wc / café trip running at lunch time is cut (A).
 * A host's visitor collection (`visit`) is skeleton.
 */
export const PRIORITY = { spontaneous: 1, lunch: 1.5, skeleton: 2 } as const;

export const CHAT_DURATION_S = 60; // A

export interface SpaceQuery {
  tag: ProgrammeTag; capacity?: number; nearest_to?: string /* room id; default: first participant's room */;
  /** Fixed seat (target id): every participant goes to it, no room search (desk lunch, §9). */
  target?: string;
}

/** Config-shape planned event (`population.events[]`, emitted by the generator or scripted by a test). */
export interface PlannedEvent {
  kind: EventKind;
  participants: number[];
  t_start_s: number;
  duration_s: number;
  space?: SpaceQuery;
  /** Default skeleton; the generator plans lunch at PRIORITY.lunch. */
  priority?: number;
}

/** Runtime request for a rule-triggered event: queued at step n, fires at n + 1 (§9). */
export interface SpawnRequest {
  kind: EventKind;
  participants: number[];
  duration_s?: number;
  space?: SpaceQuery;
  priority?: number;
}

export type EventState = 'pending' | 'gathering' | 'running' | 'done' | 'dropped';
export const EVENT_STATES: EventState[] = ['pending', 'gathering', 'running', 'done', 'dropped'];

export interface SimEvent {
  id: number;
  kind: EventKind;
  priority: number;
  participants: number[];
  /** Target index per participant once a space is claimed (−1 = stay in place). */
  seats: number[];
  space: SpaceQuery | null;
  /** Room index claimed, −1 = none / in place. */
  room: number;
  nearest_to: number;
  state: EventState;
  t_start_step: number;
  duration_steps: number;
  t0_step: number;
  t_end_step: number;
  /** `visit`: the visitor the host collects (its wait ends when the event does), −1 otherwise; and the meeting point. */
  guest: number;
  point: { level: number; p: [number, number] } | null;
}

export class V2NotBuilt extends Error {
  code = 'E_V2_NOT_BUILT';
  constructor() { super('E_V2_NOT_BUILT: event_manager "v2" is scheduled after Phase 7 (spec §9, §14)'); }
}
