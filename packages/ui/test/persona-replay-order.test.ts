import { expect, it } from 'vitest';
import { orderedReplay } from '../src/replay/orderedReplay';
import type { Replay } from '../src/replay/Replay';

it('the new view seek wins after an old view pending advance, and later failures do not block navigation', async () => {
  let release!: () => void, time = 0;
  const calls: string[] = [];
  const replay = orderedReplay({
    advance: async () => { calls.push('advance'); await new Promise<void>(r => { release = r; }); time = 20; return new Float32Array([time]); },
    seek: async (t: number) => { calls.push(`seek ${t}`); if (t < 0) throw new Error('invalid'); time = t; return { t_s: t, source: 'ring' as const }; },
    time: () => time,
  } as Replay);
  const oldView = replay.advance(2); await Promise.resolve();
  const newView = replay.seek(0); await Promise.resolve();
  expect(calls).toEqual(['advance']);
  release(); await oldView; await newView;
  expect(calls).toEqual(['advance', 'seek 0']); expect(replay.time()).toBe(0);
  await expect(replay.seek(-1)).rejects.toThrow('invalid');
  await replay.seek(10); expect(replay.time()).toBe(10);
});
