// Coding-agent unit tests (not a gate file): t quantile used by the run-set CI, and the analysis worker adapter.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildGrid, loadPlan, vga, type Plan } from '@behavior-sim/sim-core';
import { tQuantile } from '../src/runset/aggregate';
import { attachAnalysis, type FromAnalysis, type ToAnalysis } from '../src/analysis/vgaWorker';

const raw = (name: string) => JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${name}.json`, import.meta.url), 'utf8'));

describe('run set helpers', () => {
  it('t quantile matches published t₀.₉₇₅ values', () => {
    for (const [df, t] of [[1, 12.7062047], [2, 4.3026527], [4, 2.7764451], [10, 2.2281389], [30, 2.0422725], [1000, 1.9623391]])
      expect(Math.abs(tQuantile(0.975, df) - t), `df ${df}`).toBeLessThan(1e-6);
  });
});

describe('analysis worker', () => {
  it('posts vga for a level and graph depth, errors on a bad level', () => {
    const out: FromAnalysis[] = [];
    let send: (m: ToAnalysis) => void = () => {};
    attachAnalysis({ post: (m) => out.push(m), onMessage: (cb) => { send = cb; } });
    const json = raw('office-floor');
    send({ type: 'vga', runId: 'r', plan: json, level: 'L00' });
    send({ type: 'graphDepth', runId: 'r', plan: json });
    send({ type: 'vga', runId: 'r', plan: json, level: 'nope' });
    const v = out[0] as Extract<FromAnalysis, { type: 'vga' }>;
    expect(v.type).toBe('vga');
    expect([...v.hh]).toEqual([...vga(buildGrid(loadPlan(json) as Plan, 'L00', 1.0))]);
    expect(out[1].type).toBe('graphDepth');
    expect(out[2]).toMatchObject({ type: 'error', code: 'E_LEVEL' });
  });
});
