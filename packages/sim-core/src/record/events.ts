// Event log records (spec §10). Phase 2 emits door_crossing, dwell and occupancy; the rest arrive with their phases.
export type Posture = 'sitting' | 'standing';

export type EventRecord =
  | { kind: 'ramp_traversal'; link: string; actor: number; from_level: string; to_level: string; t0: number; t1: number; length_m: number }
  | { kind: 'door_crossing'; door: string; actor: number; t: number; dir: 'ab' | 'ba' }
  | { kind: 'dwell'; actor: number; room: string; target?: string; /** step 3 (§9): a programme-zone dwell */ zone?: string; t0: number; t1: number; posture: Posture }
  | { kind: 'occupancy'; room: string; t: number; n: number }
  | { kind: 'queue'; queue: string; actor: number; t_join: number; t_served: number }
  | { kind: 'encounter'; encounter: 'planned' | 'chance' | 'copresence' | 'candidate'; a: number; b: number; t0: number; t1: number; cell: number; level: string; posture_a: Posture; posture_b: Posture }
  | { kind: 'event'; event_id: string; event_kind: string; participants: number[]; t0: number; t1: number; space: string; interrupted?: boolean; /** §9.1 C3 (owner 2026-11-03): a meeting the event manager dropped; absent otherwise. */ dropped?: 'no_space' | 'too_few' };
