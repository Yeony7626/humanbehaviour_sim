// Regression: a visitor's host was drawn among all occupants, and one never present in the window (empty agenda) crashed
// generatePopulation at host.agenda[0].target (office-floor meta.p3 population, seeds 2, 4, 5). Found in Phase 4.
import { describe, expect, it } from 'vitest';
import { createStreams, generatePopulation, resolveConfig } from '../src/index';
import { load, raw } from './fixtures';

describe('P3 generator hosts', () => {
  it('generator.visitor_host_is_present_in_window', () => {
    const f = raw('office-floor'), plan = load(f);
    const absent: number[] = [];
    for (const seed of [1, 2, 3, 4, 5]) {
      const config = resolveConfig({ run: { seed, walk_cell_m: 0.25 }, occupancy: { k_meas: { default: 1, peak: 1 }, k_user: f.meta.p3.k_user } });
      const pop = generatePopulation(plan, config, createStreams(seed));
      const occupants = pop.actors.filter((a) => a.role === 'occupant');
      const visitors = pop.actors.filter((a) => a.role === 'visitor');
      expect(visitors.length, `seed ${seed}`).toBeGreaterThan(0);
      if (occupants.some((a) => a.agenda.length === 0)) absent.push(seed);
      for (const v of visitors) {
        const desk = v.agenda[1].target;
        expect(desk, `seed ${seed}`).toBeDefined();
        // The visited desk belongs to an occupant who is present at some point.
        expect(occupants.some((o) => o.agenda.length > 0 && o.agenda[0].target === desk), `seed ${seed} desk ${desk}`).toBe(true);
      }
    }
    // P = 20, peak presence 18 (NECB-A 0.9) ⇒ 2 occupants are never present on every seed; 2, 4, 5 drew one as a host and crashed.
    expect(absent).toEqual([1, 2, 3, 4, 5]);
  });
});
