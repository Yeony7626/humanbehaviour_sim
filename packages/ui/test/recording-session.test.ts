import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { expect, it, vi } from 'vitest';
import type { FromWorker, PartialRunConfig, ToWorker } from '@behavior-sim/sim-core';
import { RunSession } from '../src/app/session';
import type { SavedRecording } from '../src/app/recordingCache';
import { completeRecording } from '../src/app/recordingCache';
const cache = vi.hoisted(() => ({ saved: null as SavedRecording | null }));
vi.mock('../src/app/recordingCache', async original => ({
  ...await original<typeof import('../src/app/recordingCache')>(),
  loadRecording: async (key: string) => cache.saved?.key === key ? structuredClone(cache.saved) : null,
  saveRecording: async (saved: SavedRecording) => { cache.saved = structuredClone(saved); return true; },
}));
it('saves a real completed worker day and restores all evidence and exact replay without starting a worker', async () => {
  const fx = JSON.parse(readFileSync(new URL('../../../fixtures/replay/p6-replay.json', import.meta.url), 'utf8'));
  const raw = JSON.parse(readFileSync(new URL('../../../fixtures/plans/office-floor.json', import.meta.url), 'utf8'));
  const config = fx.config as PartialRunConfig;
  const w = new Worker(new URL('./simWorkerNode.ts', import.meta.url), { execArgv: ['--import', new URL('./ts-register.mjs', import.meta.url).href] });
  const first = new RunSession({ runId: 'first', cacheRecording: true, env: { build_hash: 'test', engine: 'node' }, port: { post: (m: ToWorker) => w.postMessage(m), onMessage: cb => w.on('message', (m: FromWorker) => cb(m)) } });
  const post = vi.fn();
  const second = new RunSession({ runId: 'second', cacheRecording: true, env: { build_hash: 'test', engine: 'node' }, port: { post, onMessage: () => {} } });
  try {
    await first.run(raw, config); expect(cache.saved?.chunks.length).toBeGreaterThan(0);
    expect(completeRecording(cache.saved!, first.resolved.run.dt_s * first.resolved.run.record_every_steps)).toBe(true);
    await second.run(raw, config);
    expect(second.restoredRecording).toBe(true); expect(second.events).toEqual(first.events);
    expect(second.series).toEqual(first.series); expect(second.trajectories).toEqual(first.trajectories);
    expect(second.snapshots).toEqual(first.snapshots); expect(second.acc).toEqual(first.acc);
    for (const t of [65, 150, 500, 799]) {
      await first.replay.seek(t); await second.replay.seek(t);
      expect(second.replay.frame()).toEqual(first.replay.frame());
      await first.replay.advance(); await second.replay.advance();
      expect(second.replay.frame()).toEqual(first.replay.frame());
    }
    expect(post).not.toHaveBeenCalled();
  } finally { first.dispose(); second.dispose(); await w.terminate(); }
}, 30000);
