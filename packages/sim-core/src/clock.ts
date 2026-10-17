// Sim clock (spec §5): dt default 0.1 s; all timers are integer step counts; t = step × dt.
export const DT_DEFAULT_S = 0.1;

/** Seconds → whole steps (nearest), never negative. */
export const stepsOf = (seconds: number, dt: number) => Math.max(0, Math.round(seconds / dt));

/** Step → sim seconds. Computed as step × dt exactly as the spec states it; frames store this value. */
export const timeAt = (step: number, dt: number) => step * dt;
