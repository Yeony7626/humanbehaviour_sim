import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSim, loadPlan, resolveConfig, type FromWorker, type Plan, type ToWorker } from '@behavior-sim/sim-core';
import { attachSim } from '../src/worker/simWorker';
import { createClient } from '../src/worker/workerClient';
import { createReplay } from '../src/replay/Replay';

describe('forward seek after rewind (non-gate)', () => {
  it('replays the reviewed three-hour office day through End with complete history and exact frames', async () => {
    const raw = JSON.parse(readFileSync(new URL('../../../fixtures/plans/office-floor.json', import.meta.url), 'utf8'));
    const base = resolveConfig({ preset: 'office', run: { seed: 1, duration_s: 10800 }, scenario: { weekday: 'wed' } });
    const config = resolveConfig({ ...base, profiles: base.profiles.map(p => ({ ...p, mobility: { impaired_share: .2 } })),
      parameters: { ...base.parameters, office_day: { work_s: [27000, 28800], lunch_s: [1800, 3600],
        arrival_window_s: [25200, 34200], rush_window_s: [28800, 30600], rush_share: .7 } } });
    const runId = 'forward-seek-regression', direct = createSim(loadPlan(raw) as Plan, config, { run_id: runId });
    while (!direct.done) direct.step();
    const messages: FromWorker[] = [];
    let receive!: (m: ToWorker) => void, deliver!: (m: FromWorker) => void;
    attachSim({ post(m) { messages.push(m); deliver(m); }, onMessage(cb) { receive = cb; }, now: () => 0, schedule: () => 0, cancel() {} });
    const client = createClient({ post: m => receive(m), onMessage: cb => { deliver = cb; } }, runId);
    const replay = createReplay(client);
    await client.init(raw, config);
    client.step(direct.total_steps);
    const referenceFrame = (t: number) => direct.log.frames.slice(Math.round(t / .5) * direct.frame_stride, (Math.round(t / .5) + 1) * direct.frame_stride);
    for (const t of [5581, 10800, 5400, 10620, 5581, 10800]) {
      await replay.seek(t);
      expect(replay.time()).toBe(t);
      expect(replay.frame()).toEqual(referenceFrame(t));
      expect(messages.filter(m => m.type === 'error')).toEqual([]);
      if (t === 10800) {
        const done = [...messages].reverse().find(m => m.type === 'done');
        expect(done?.type === 'done' && done.runRecord).toEqual(direct.runRecord());
        const events = [...messages].reverse().find(m => m.type === 'events');
        if (events?.type === 'events') expect(events.records).toEqual(direct.events.slice(-events.records.length));
      }
    }
    // A direct seek to the completed checkpoint still supplies the final frame on the subsequent pull.
    await client.seek(10800);
    const before = messages.length;
    client.step(1);
    const endFrames = messages.slice(before).find(m => m.type === 'frames');
    expect(endFrames?.type === 'frames' && endFrames.buffer).toEqual(referenceFrame(10800));
    expect(messages.filter(m => m.type === 'error')).toEqual([]);
    replay.dispose();
  });
});
