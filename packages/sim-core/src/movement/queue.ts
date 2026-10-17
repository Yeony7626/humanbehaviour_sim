// Why an actor is held (Actor.q_kind; keyframed). State 3 "queued" (spec §3.1) covers every waiting kind.
export const Q = {
  none: 0,
  /** Waiting for a door token (Actor.q_ref = door index). */
  door: 1,
  /** Next density cell is full (q_ref = −1). */
  blocked: 2,
  /** Waiting at a stair entry for on-link capacity (q_ref = link index). */
  stair: 3,
  /** Waiting at an elevator stop (q_ref = stop index). */
  elevator: 4,
  /** In a car (state 4, riding). */
  riding: 5,
  /** In a service-point queue (q_ref = service point index). */
  service: 6,
  /** Server assigned: walking to the counter, then served (dwell = Actor.svc_steps). */
  served: 7,
} as const;

/** Queued actors in FIFO order: join step, then id. */
export const fifo = <A extends { q_join: number; id: number }>(xs: A[]) => xs.sort((a, b) => a.q_join - b.q_join || a.id - b.id);
