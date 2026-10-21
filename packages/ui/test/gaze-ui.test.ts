// Gaze UI derivations and on-demand store (coding-agent tests, not gate files): spec §11.1 (signage ranking, peak band,
// per 100 person-h, run-set mean refusing a gaze_hash mix, two confidence labels per band, displayed checks), §3 `gaze`.
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import { createGaze, encodeGaze, loadPlan, resolveConfig, type FromWorker, type GazeOutput, type GazeSample, type PartialRunConfig, type Plan } from '@behavior-sim/sim-core';
import { averageGaze, bandText, checkRows, faceName, faceSide, floorPerM2, gazeFindings, p98, refAgainst, sharedMax, signWalls, wallRun, LITTLE_DATA_PERSON_H } from '../src/gaze/derive';
import { GAZE_CONFIDENCE, BAND_NOTE } from '../src/gaze/confidence';
import { GazeRun, type PortFactory } from '../src/gaze/store';

const fx = (rel: string) => JSON.parse(readFileSync(new URL(`../../../fixtures/${rel}`, import.meta.url), 'utf8'));
const TWO = fx('gaze/two-rooms-wall.json');
const TICKS: { t_s: number; samples: GazeSample[] }[] = fx('gaze/two-rooms-wall.samples.json').ticks;
const plan = loadPlan(TWO) as Plan;
const gazeOf = (ticks = TICKS, gaze: Record<string, unknown> = {}): GazeOutput => {
  const g = createGaze(plan, resolveConfig({ run: { seed: 1 }, gaze: { enabled: true, ...gaze } }));
  for (const t of ticks) g.observe(t.t_s, t.samples);
  return g.result();
};

describe('gaze UI derivations', () => {
  it('gaze_ui.signage_walls_named_with_band', () => {
    const l = gazeOf().levels[0], sw = signWalls(l, plan);
    expect(sw.length).toBeGreaterThan(0);
    expect(sw.length).toBeLessThanOrEqual(5);
    // Walkers and standers in A face +x: the best wall is A's shared wall x = 10, A's east wall.
    expect(sw[0].face.room).toBe('A');
    expect(sw[0].face.a[0]).toBeCloseTo(10, 9);
    expect(faceSide(sw[0].face, plan, 'A')).toBe('east wall');
    expect(sw[0].name).toMatch(/east wall \(part \d of \d\)$/); // a 10 m wall is cut into 2 m chunks
    expect(wallRun(l, sw[0].face).length).toBe(5);
    expect(sw[0].band).toEqual(sw[0].face.peak_band);
    expect(bandText(sw[0].band)).toMatch(/^\d(\.\d)?–\d(\.\d)? m$/);
    // Ranked by mover look-s per m², descending; per-100-person-h scaling applied.
    for (let i = 1; i < sw.length; i++) expect(sw[i].perM2).toBeLessThanOrEqual(sw[i - 1].perM2);
    expect(refAgainst([1.0, 1.4], 1.5)).toBe('above'); expect(refAgainst([1.2, 1.6], 1.5)).toBe('in'); expect(refAgainst([1.6, 2.0], 1.5)).toBe('below');
    expect(faceName(plan, sw[0].face)).toMatch(/· east wall$/);
  });

  it('gaze_ui.per_100_person_h_round_trip', () => {
    const l = gazeOf().levels[0];
    const ps = Object.values(l.person_s).reduce((a, b) => a + b, 0);
    expect(l.per_100_person_h).toBeCloseTo(360000 / ps, 9);
    const v = floorPerM2(l), c2 = l.G.floor.cell_m ** 2;
    let back = 0, raw = 0;
    for (let i = 0; i < v.length; i++) { back += (v[i] * c2) / l.per_100_person_h; raw += l.G.floor.look_s[i]; }
    expect(Math.abs(back - raw) / raw).toBeLessThan(1e-12);
  });

  it('gaze_ui.findings_found_change_and_little_data', () => {
    const l = gazeOf().levels[0], fs = gazeFindings(l, plan);
    // Three ticks of six people = 9 person-s: far below the little-data line, so the level says so first.
    expect(fs[0].id).toBe('gaze-little-data');
    expect(LITTLE_DATA_PERSON_H).toBeGreaterThan(0);
    const sign = fs.find((f) => f.id === 'gaze-sign-1')!;
    expect(sign.found).toContain('best signage wall');
    expect(sign.found).toContain(bandText(signWalls(l, plan)[0].band));
    for (const f of fs) { expect(f.found.length).toBeGreaterThan(10); expect(f.change.length).toBeGreaterThan(10); }
  });

  it('gaze_ui.run_set_mean_and_refusal', () => {
    const a = gazeOf(), b = gazeOf(TICKS.slice(0, 2));
    const m = averageGaze([a, b]), la = a.levels[0], lb = b.levels[0], lm = m.levels[0];
    for (let i = 0; i < lm.G.floor.look_s.length; i += 37) expect(lm.G.floor.look_s[i]).toBeCloseTo((la.G.floor.look_s[i] + lb.G.floor.look_s[i]) / 2, 12);
    expect(lm.person_s.walk).toBeCloseTo((la.person_s.walk + lb.person_s.walk) / 2, 12);
    expect(lm.G.signage.length).toBeGreaterThan(0);
    expect(averageGaze([a])).toBe(a);
    // A different gaze block (another gaze_hash) is refused, as config.hash is for run sets (§11.1, §4).
    expect(() => averageGaze([a, gazeOf(TICKS, { max_m: 20 })])).toThrow(/E_GAZE_MIX/);
  });

  it('gaze_ui.checks_and_confidence_labels', () => {
    const l = gazeOf().levels[0];
    const rows = checkRows({ ...l, checks: { ...l.checks, floor_furniture_share: { value: 0.4, person_s: 100, band: [0.35, 0.5] }, visitor_seek_share: { value: 0.27, person_s: 10, band: [0.01, 0.05] }, people_share_los_ab: { value: null, person_s: 0, band: [0.15, 0.25] } } });
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.floor_furniture_share.inBand).toBe(true);
    expect(by.visitor_seek_share.inBand).toBe(false); // out of band shown plainly, not hidden
    expect(by.people_share_los_ab.inBand).toBeNull();
    // A height band carries two labels: walking part sourced / medium, seeking part assumption / low (§11.1).
    expect(GAZE_CONFIDENCE.bandWalking.cls).toBe('sourced');
    expect(GAZE_CONFIDENCE.bandWalking.label).toMatch(/medium/);
    expect(GAZE_CONFIDENCE.bandWalking.tip).toContain('Height from measured walking eye angle; head assumed level (indirect evidence)');
    expect(GAZE_CONFIDENCE.bandSeeking.cls).toBe('assumption');
    expect(GAZE_CONFIDENCE.bandSeeking.label).toMatch(/low/);
    expect(GAZE_CONFIDENCE.bandSeeking.tip).toContain('Sign-seeking height aimed at a horizon scan (no signs in the plan yet), not measured gaze');
    expect(GAZE_CONFIDENCE.geometry.cls).toBe('geometry');
    expect(GAZE_CONFIDENCE.inView.cls).not.toBe('geometry');
    expect(BAND_NOTE).toMatch(/seeking mode/);
  });

  it('gaze_ui.shared_scale_helpers', () => {
    expect(sharedMax(3, 7, NaN)).toBe(7);
    expect(p98(Float64Array.from({ length: 100 }, (_, i) => i + 1))).toBe(98);
    expect(p98([0, 0])).toBe(0);
  });
});

const office = fx('plans/office-floor.json');
const nodePorts: PortFactory = () => {
  const w = new Worker(new URL('./simWorkerNode.ts', import.meta.url), { execArgv: ['--import', new URL('./ts-register.mjs', import.meta.url).href] });
  return { port: { post: (m) => w.postMessage(m), onMessage: (cb: (m: FromWorker) => void) => w.on('message', cb) }, terminate: () => { void w.terminate(); } };
};

describe('gaze store (on demand)', () => {
  it('gaze_ui.store_runs_requested_seeds_once_and_means_them', { timeout: 300_000 }, async () => {
    const cfg: PartialRunConfig = { preset: 'office', run: { seed: 1, walk_cell_m: 0.25 }, scenario: { window: { start_s: 9 * 3600, end_s: 9 * 3600 + 600 } }, occupancy: { k_meas: { default: 1, peak: 1 }, k_user: office.meta.p3.k_user } };
    const run = new GazeRun(office, cfg, { build_hash: 'ui-test' }, nodePorts);
    const progress: number[] = [];
    run.onChange(() => progress.push(run.state.progress));
    run.request([1]); run.request([1]); // a repeated request is not queued twice
    await new Promise<void>((r) => { const off = run.onChange(() => { if (run.state.phase === 'done') { off(); r(); } }); });
    expect(run.state.seeds).toEqual([1]);
    expect(progress.some((p) => p > 0 && p < 1)).toBe(true);
    const one = run.shown()!;
    expect(one.run.seed).toBe(1);
    expect(one.levels.length).toBe(2);
    run.request([1, 2]);
    await new Promise<void>((r) => { const off = run.onChange(() => { if (run.state.phase === 'done') { off(); r(); } }); });
    expect(run.state.seeds).toEqual([1, 2]);
    const mean = run.shown()!, two = run.outputs.get(2)!;
    expect(Number.isNaN(mean.run.seed)).toBe(true);
    expect(mean.levels[1].person_s.seat).toBeCloseTo((one.levels[1].person_s.seat + two.levels[1].person_s.seat) / 2, 9);
    // Same seed again in a fresh run gives the same bytes (deterministic).
    const again = new GazeRun(office, cfg, { build_hash: 'ui-test' }, nodePorts);
    again.request([1]);
    await new Promise<void>((r) => { const off = again.onChange(() => { if (again.state.phase === 'done') { off(); r(); } }); });
    expect(Buffer.compare(Buffer.from(encodeGaze(again.shown()!)), Buffer.from(encodeGaze(one)))).toBe(0);
  });
});
