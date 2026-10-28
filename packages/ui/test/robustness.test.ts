// Coding-agent tests, not a gate file: the A/B robustness check (owner decision 2026-10-20) — the variant table and its run
// configs, the class rule (sign + materiality of the mean paired difference, not the CI), the seeds 1–3 control and the
// per-row result (holds / depends / not tested).
import { describe, expect, it } from 'vitest';
import { configHash, resolveConfig, type PartialRunConfig } from '@behavior-sim/sim-core';
import { badgeText, dirClass, robustness, robustSentence, ROBUSTNESS, variantConfig, variantLabel } from '../src/ab/robustness';
import { withMaterial, type Row } from '../src/ab/scorecard';
import { pairedDelta } from '../src/app/design/stats';
import type { MetricDef } from '../src/app/design/model';

/** The office variants (the nine of 2026-10-20); step 3 appends six residential ones (§11.5), selected by `applies_to`. */
const OFFICE_VARIANTS = ROBUSTNESS.variants.filter((v) => v.applies_to !== 'residential');
const BASE: PartialRunConfig = { preset: 'office', run: { seed: 1, walk_cell_m: 0.25, snapshot_every_s: 900, snapshot_offset_s: 450 }, occupancy: { k_meas: { default: 1, peak: 1 } } };

describe('variant table and run configs', () => {
  it('robustness.variant_set_as_proposed', () => {
    expect(ROBUSTNESS.seeds).toEqual([1, 2, 3]);
    expect(ROBUSTNESS.variants.map((v) => v.id)).toEqual(['trips-0.7', 'trips-1.3', 'lunch-out-0.15', 'lunch-out-0.35', 'radius-1.2', 'radius-1.8', 'speed-0.9', 'speed-1.1', 'desk-other',
      'parcels-0.6', 'parcels-1.6', 'courier-day', 'courier-evening', 'laundry-1.0', 'laundry-2.5']);
    expect(new Set(ROBUSTNESS.variants.map((v) => v.id)).size).toBe(ROBUSTNESS.variants.length);
  });
  it('robustness.variant_configs_change_one_assumption', () => {
    const b = resolveConfig(BASE), hashes = new Set([configHash(b)]);
    const r = (id: string) => resolveConfig(variantConfig(BASE, id));
    expect(r('trips-0.7').parameters.intermediate.per_day).toEqual({ wc: 1.96, 'cafe-kitchen': 2.66, 'print-aux': 1.05 });
    expect(r('trips-1.3').parameters.intermediate.per_day.wc).toBeCloseTo(3.64, 9);
    const L = r('lunch-out-0.35').parameters.lunch.location;
    expect(L.out).toBe(0.35);
    expect(L.desk + L['cafe-kitchen'] + L.out).toBeCloseTo(1, 6);
    expect(L.desk / L['cafe-kitchen']).toBeCloseTo(0.45 / 0.3, 4); // desk : café ratio kept (A)
    expect(r('lunch-out-0.15').parameters.lunch.location).toEqual({ desk: 0.51, 'cafe-kitchen': 0.34, out: 0.15 });
    expect(r('radius-1.8').parameters.encounter.r_m).toBe(1.8);
    expect(r('speed-0.9').parameters.speed.free_mean_mps).toBeCloseTo(1.206, 9);
    expect(r('speed-1.1').parameters.speed.free_sd_mps).toBeCloseTo(0.286, 9);
    expect(r('desk-other').occupancy.desk_policy).toBe('hot-desk');
    expect(resolveConfig(variantConfig({ ...BASE, occupancy: { ...BASE.occupancy, desk_policy: 'hot-desk' } }, 'desk-other')).occupancy.desk_policy).toBe('assigned');
    expect(variantLabel(ROBUSTNESS.variants[8], BASE)).toMatch(/^hot-desking/);
    for (const v of OFFICE_VARIANTS) {
      const c = r(v.id);
      // Everything else is the base: the scenario, the occupancy, the run control (seed list set by the runner).
      expect(c.occupancy.k_meas).toEqual(b.occupancy.k_meas);
      expect(c.run.walk_cell_m).toBe(0.25);
      hashes.add(configHash(c));
    }
    expect(hashes.size).toBe(OFFICE_VARIANTS.length + 1); // each variant is its own cache entry
    // Step 3: the six residential variants change only the residential block of a residential config.
    const RB: PartialRunConfig = { preset: 'residential', run: { seed: 1 } };
    const rb = resolveConfig(RB), rr = (id: string) => resolveConfig(variantConfig(RB, id)).residential!;
    expect(rr('parcels-0.6').activities['parcel-pickup'].per_unit_day).toBeCloseTo(0.6 * rb.residential!.activities['parcel-pickup'].per_unit_day, 6);
    expect(rr('parcels-1.6').couriers['parcel-courier'].per_unit_day).toBeCloseTo(1.6 * rb.residential!.couriers['parcel-courier'].per_unit_day, 6);
    expect(rr('laundry-2.5').activities.laundry.per_unit_day).toBeCloseTo(2.5 / 7, 6);
    const day = rr('courier-day').couriers['parcel-courier'].profile!.weekday;
    expect(day.slice(9, 18).reduce((a, b) => a + b, 0)).toBeCloseTo(0.9, 5);
    const rh = new Set([configHash(rb)]);
    for (const v of ROBUSTNESS.variants.filter((x) => x.applies_to === 'residential')) rh.add(configHash(resolveConfig(variantConfig(RB, v.id))));
    expect(rh.size).toBe(7);
  });
});

const DEF = (over: Partial<MetricDef> = {}): MetricDef => ({ key: 'm', q: 2, label: 'metric', unit: 's', kind: 'run', better: 'lower', window: 'whole run', ...over });
/** A row from paired per-seed values of A and B. */
function row(a: number[], b: number[], def = DEF(), key = def.key): Row {
  const am = a.reduce((s, x) => s + x, 0) / a.length;
  const d = withMaterial(pairedDelta(a, b, def.kind === 'geometry'), am, def.unit);
  const better = !def.better || !d.clear || d.material === false ? null : def.better === 'lower' ? d.mean < 0 : d.mean > 0;
  return { key, def, label: def.label, unit: def.unit, d, better };
}

describe('class rule and per-row result', () => {
  it('robustness.class_is_sign_and_materiality_not_ci', () => {
    expect(dirClass(row([20, 21, 22], [10, 11, 12]))).toBe('better');
    expect(dirClass(row([20, 21, 22], [30, 31, 32]))).toBe('worse');
    expect(dirClass(row([20, 21, 22], [20.3, 21.3, 22.3]))).toBe('same'); // under 1 s: ≈ same
    // Noisy 3-seed difference: the CI includes 0 (rowVerdict "= same") but the class still reads the mean's direction.
    const noisy = row([20, 30, 10], [12, 31, 2]);
    expect(noisy.d.clear).toBe(false);
    expect(dirClass(noisy)).toBe('better');
    expect(dirClass(row([1, 2, 3], [4, 5, 6], DEF({ better: undefined })))).toBeNull(); // descriptive
  });
  it('robustness.holds_depends_not_tested', () => {
    const base = [row([20, 21, 22, 20, 21], [10, 11, 12, 10, 11], DEF(), 'a'), row([20, 21, 22, 20, 21], [10, 11, 12, 10, 11], DEF(), 'b'),
      row([20, 25, 15, 22, 18], [21, 24, 16, 21, 19], DEF(), 'c'), row([1, 2, 3, 4, 5], [2, 3, 4, 5, 6], DEF({ better: undefined }), 'd'),
      row([20, 21, 22, 20, 21], [19.4, 20.3, 21.2, 19.5, 20.4], DEF(), 'e')];
    const ctl = [row([20, 21, 22], [10, 11, 12], DEF(), 'a'), row([20, 21, 22], [10, 11, 12], DEF(), 'b'), row([20, 25, 15], [21, 24, 16], DEF(), 'c'),
      row([20, 21, 22], [10, 11, 12], DEF(), 'e')]; // e: 5 seeds ≈ same, seeds 1–3 B better → not testable
    const same = [row([20, 21, 22], [10, 11, 12], DEF(), 'a'), row([20, 21, 22], [10, 11, 12], DEF(), 'b'), row([20, 21, 22], [10, 11, 12], DEF(), 'e')];
    const flip = [row([20, 21, 22], [10, 11, 12], DEF(), 'a'), row([20, 21, 22], [20.2, 21.2, 22.2], DEF(), 'b')]; // b → ≈ same
    const vs = OFFICE_VARIANTS.map((v, i) => ({ v, rows: i === 3 ? flip : same }));
    const r = robustness(base, ctl, vs);
    expect(r.get('a')!.status).toBe('holds');
    expect(badgeText(r.get('a')!)).toBe('holds');
    expect(robustSentence(r.get('a')!)).toMatch(/B better holds under all 9 tested/);
    expect(r.get('b')!.status).toBe('depends');
    expect(r.get('b')!.flips).toEqual([{ variant: 'lunch-out-0.35', assumption: 'lunch_out', label: 'lunch out of the building 0.35', to: 'same' }]);
    expect(badgeText(r.get('b')!)).toBe('depends on share eating lunch out of the building');
    expect(robustSentence(r.get('b')!)).toBe('Depends: lunch out of the building 0.35: B better → ≈ same.');
    expect(r.get('c')!.status).toBe('not tested'); // no clear difference at base
    expect(r.get('d')!.status).toBe('not tested'); // descriptive
    expect(r.get('e')!.status).toBe('not tested'); // the control disagrees
    expect(r.get('e')!.reason).toMatch(/too close to call with 3 seeds/);
    // While variants are still running: "holds so far".
    const part = robustness(base, ctl, vs.map((x, i) => (i < 4 ? x : { ...x, rows: null })));
    expect(part.get('a')!.status).toBe('pending');
    expect(badgeText(part.get('a')!)).toBe('holds so far (4 of 9)');
  });
});

describe('runner limits', () => {
  it('robustness.limiter_caps_simulations_in_order', async () => {
    const { limiter, simLanes, MAX_SIMS } = await import('../src/ab/robustnessRun');
    expect(simLanes()).toBeLessThanOrEqual(MAX_SIMS);
    const gate = limiter(2), started: number[] = [];
    let live = 0, peak = 0;
    const task = (i: number) => () => new Promise<number>((res) => { started.push(i); live++; peak = Math.max(peak, live); setTimeout(() => { live--; res(i); }, 5); });
    const out = await Promise.all([0, 1, 2, 3, 4].map((i) => gate(task(i))));
    expect(out).toEqual([0, 1, 2, 3, 4]);
    expect(peak).toBe(2);
    expect(started).toEqual([0, 1, 2, 3, 4]); // first asked, first run (the first variants finish first)
  });
});
