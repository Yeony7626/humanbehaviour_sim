// Event layer types (spec §9). One structure for v1 planned events and rule-triggered spontaneous ones.
import type { ProgrammeTag } from '../plan/schema';

/** Event kinds; the index is the keyframe code. */
export const EVENT_KINDS = ['meeting', 'wc', 'cafe-kitchen', 'print-aux', 'chat', 'amenity', 'parcel-room', 'reception', 'custom'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** Skeleton (planned) events always win over spontaneous ones (§9 conflict rule). */
export const PRIORITY = { spontaneous: 1, skeleton: 2 } as const;

export const CHAT_DURATION_S = 60; // A

export interface SpaceQuery { tag: ProgrammeTag; capacity?: number; nearest_to?: string /* room id; default: first participant's room */ }

/** Config-shape planned event (`population.events[]`, emitted by the generator or scripted by a test). */
export interface PlannedEvent {
  kind: EventKind;
  participants: number[];
  t_start_s: number;
  duration_s: number;
  space?: SpaceQuery;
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
}

export class V2NotBuilt extends Error {
  code = 'E_V2_NOT_BUILT';
  constructor() { super('E_V2_NOT_BUILT: event_manager "v2" is scheduled after Phase 7 (spec §9, §14)'); }
}
