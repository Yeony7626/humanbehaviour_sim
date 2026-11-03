import { loadPlan, type Plan } from '@behavior-sim/sim-core';

/** Frozen presentation recording: seconds, count, then x/y/level/speed/heading/state per actor. */
export type HeroFrame = readonly (number | null)[];
export interface HeroRecording {
  schema: 1;
  source: string;
  rawPlan: unknown;
  plan: Plan;
  planSha256: string;
  framesSha256: string;
  duration: number;
  frameInterval: number;
  seed: number;
  frames: readonly HeroFrame[];
}
export interface HeroActor {
  id: number; x: number; y: number; level: number; speed: number; heading: number; state: number;
}
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Validate the file before any drawing; inactive slots legitimately contain null coordinates. */
export function decodeHeroRecording(value: unknown): HeroRecording {
  if (!object(value) || value.schema !== 1 || typeof value.source !== 'string'
    || value.duration !== 480 || value.frameInterval !== .5 || !Number.isInteger(value.seed)
    || typeof value.planSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.planSha256)
    || typeof value.framesSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.framesSha256)
    || !Array.isArray(value.frames) || value.frames.length !== 961) throw new Error('The example recording has an unsupported format.');
  const plan = loadPlan(value.plan);
  if (Array.isArray(plan)) throw new Error('The recorded floor plan could not be read.');
  for (let i = 0; i < value.frames.length; i++) {
    const frame: unknown = value.frames[i];
    if (!Array.isArray(frame) || frame.length < 2 || (frame.length - 2) % 6 !== 0
      || frame[0] !== i * .5 || !Number.isInteger(frame[1]) || frame[1] < 0 || frame[1] > (frame.length - 2) / 6)
      throw new Error(`The example recording is incomplete at frame ${i}.`);
    for (let id = 0; id < frame[1]; id++) {
      const offset = 2 + id * 6, state: unknown = frame[offset + 5];
      if (!finite(state) || !Number.isInteger(state) || state < 0 || state > 7)
        throw new Error(`The example recording has an invalid person at frame ${i}.`);
      if (state === 0) continue;
      const actor = frame.slice(offset, offset + 6);
      if (!actor.every(finite) || !Number.isInteger(actor[2]) || actor[2] < 0 || actor[2] >= plan.levels.length)
        throw new Error(`The example recording has an invalid position at frame ${i}.`);
    }
  }
  return { schema: 1, source: value.source, rawPlan: value.plan, plan, planSha256: value.planSha256,
    framesSha256: value.framesSha256, duration: 480, frameInterval: .5, seed: value.seed as number, frames: value.frames as HeroFrame[] };
}

/** Interpolate only active actors that stay on the same level; never blend through a level change. */
export function actorsAt(recording: HeroRecording, time: number, level = 0): HeroActor[] {
  const t = Math.max(0, Math.min(recording.duration, Number.isFinite(time) ? time : 0));
  const index = Math.min(recording.frames.length - 1, Math.floor(t / recording.frameInterval));
  const a = recording.frames[index], b = recording.frames[Math.min(index + 1, recording.frames.length - 1)];
  const fraction = t / recording.frameInterval - index, actors: HeroActor[] = [];
  for (let id = 0; id < Number(a[1]); id++) {
    const o = 2 + id * 6;
    if (!a[o + 5] || a[o + 2] !== level) continue;
    const continuing = id < Number(b[1]) && Number(b[o + 5]) > 0 && b[o + 2] === a[o + 2];
    const x = Number(a[o]), y = Number(a[o + 1]), heading = Number(a[o + 4]);
    const angle = continuing ? Math.atan2(Math.sin(Number(b[o + 4]) - heading), Math.cos(Number(b[o + 4]) - heading)) : 0;
    actors.push({ id, x: x + (continuing ? (Number(b[o]) - x) * fraction : 0), y: y + (continuing ? (Number(b[o + 1]) - y) * fraction : 0),
      level, speed: Number(a[o + 3]), heading: heading + angle * fraction, state: Number(a[o + 5]) });
  }
  return actors;
}

export function elapsedTime(time: number): string {
  const seconds = Math.max(0, Math.floor(time));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
