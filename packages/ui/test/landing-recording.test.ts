// Presentation recording integrity and playback boundaries; not a phase gate.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { actorsAt, decodeHeroRecording } from '../src/app/landing/recording';

const source = JSON.parse(readFileSync(new URL('../src/app/landing/record.json', import.meta.url), 'utf8'));
const recording = decodeHeroRecording(source);
const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

describe('landing recording', () => {
  it('preserves the actual plan, source, seed and complete recording', () => {
    expect(recording.plan.id).toBe('arch540-a-private-offices');
    expect(recording.seed).toBe(11);
    expect(recording.source).toContain('scripted 480-second presentation scenario');
    expect(sha(source.plan)).toBe(recording.planSha256);
    expect(sha(source.frames)).toBe(recording.framesSha256);
    expect(recording.frames).toHaveLength(961);
  });
  it('does not draw null inactive positions and reaches the exact final frame when scrubbed to the end', () => {
    expect(actorsAt(recording, 0)).toEqual([]);
    expect(actorsAt(recording, 165.25).length).toBeGreaterThan(0);
    expect(actorsAt(recording, 480)[0]).toMatchObject({ x: source.frames.at(-1)[2], y: source.frames.at(-1)[3] });
    expect(actorsAt(recording, 900)).toEqual(actorsAt(recording, 480));
    expect(actorsAt(recording, -20)).toEqual([]);
  });
  it('rejects an incomplete recording and invalid active coordinates before rendering', () => {
    expect(() => decodeHeroRecording({ ...source, frames: source.frames.slice(1) })).toThrow('unsupported format');
    const frames = [...source.frames];
    frames[960] = [...frames[960]]; frames[960][2] = null;
    expect(() => decodeHeroRecording({ ...source, frames })).toThrow('invalid position');
  });
  it('does not interpolate a journey across levels', () => {
    const transition = { ...recording, duration: .5, frames: [[0, 1, 2, 3, 0, 1, 0, 2], [.5, 1, 40, 50, 1, 1, 0, 2]] };
    expect(actorsAt(transition, .25, 0)[0]).toMatchObject({ x: 2, y: 3, level: 0 });
    expect(actorsAt(transition, .5, 0)).toEqual([]);
  });
});
