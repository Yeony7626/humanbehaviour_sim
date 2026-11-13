import { expect, it, vi } from 'vitest';
import { createClient } from '../src/worker/workerClient';
import { createReplay } from '../src/replay/Replay';
import { completeRecording, loadRecording, recordingKey, saveRecording } from '../src/app/recordingCache';
import type { SavedRecording } from '../src/app/recordingCache';
import type { ReadyMsg } from '../src/app/session';

it('replays exact saved frames across chunk boundaries, backwards and at the end without a worker', async () => {
  const post = vi.fn();
  const replay = createReplay(createClient({ post, onMessage: () => {} }, 'cached'));
  const ready: ReadyMsg = { type: 'ready', runId: 'cached', levels: [], max_actors: 1, frame_stride: 8, dt_s: .1, duration_s: 1200 };
  const frame = (t: number) => new Float32Array([t, 1, t / 10, 2, 0, .5, 1.25, 1]);
  const chunks = [new Float32Array([...frame(.5), ...frame(1)]), new Float32Array([...frame(1199.5), ...frame(1200)])];
  replay.restoreRecording(ready, chunks);
  await replay.seek(1199.5); expect(replay.frame()).toEqual(frame(1199.5));
  await replay.advance(); expect(replay.frame()).toEqual(frame(1200));
  await replay.advance(100); expect(replay.time()).toBe(1200);
  await replay.seek(.5); expect(replay.frame()).toEqual(frame(.5));
  await replay.advance(); expect(replay.frame()).toEqual(frame(1));
  await replay.seek(9000); expect(replay.time()).toBe(1200);
  expect(post).not.toHaveBeenCalled();
});
it('invalidates a recording for any plan, settings, seed, build or engine change', () => {
  const key = recordingKey({ id: 'a' }, { run: { seed: 1 } }, 'build-a', 'engine-a');
  expect(recordingKey({ id: 'a' }, { run: { seed: 1 } }, 'build-a', 'engine-a')).toBe(key);
  for (const other of [
    recordingKey({ id: 'b' }, { run: { seed: 1 } }, 'build-a', 'engine-a'),
    recordingKey({ id: 'a' }, { run: { seed: 2 } }, 'build-a', 'engine-a'),
    recordingKey({ id: 'a' }, { run: { seed: 1 }, scenario: { occupancy_fraction: .5 } }, 'build-a', 'engine-a'),
    recordingKey({ id: 'a' }, { run: { seed: 1 } }, 'build-b', 'engine-a'),
    recordingKey({ id: 'a' }, { run: { seed: 1 } }, 'build-a', 'engine-b'),
  ]) expect(other).not.toBe(key);
});
it('falls back normally when browser storage is unavailable', async () => {
  expect(await loadRecording('key', .5)).toBeNull();
  expect(await saveRecording({ key: 'key' } as SavedRecording)).toBe(false);
});
it('rejects truncated or missing evidence instead of presenting a partial day as complete', () => {
  const saved = { record: {}, ready: { max_actors: 0, frame_stride: 2, duration_s: 1 }, events: [], snapshots: [], acc: [], series: [], chunks: [new Float32Array([0, 0, .5, 0, 1, 0])] } as unknown as SavedRecording;
  expect(completeRecording(saved, .5)).toBe(true);
  for (const end of [.5, 600, 1200]) expect(completeRecording({ ...saved, chunks: [new Float32Array([0, 0, end, 0])], ready: { ...saved.ready, duration_s: 1200 } }, .5)).toBe(false);
  expect(completeRecording({ ...saved, events: undefined } as unknown as SavedRecording, .5)).toBe(false);
});
