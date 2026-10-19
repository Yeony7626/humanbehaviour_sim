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
      // A goal's place: its target id, else its point on a level (a perched host, spec §8 desk assignment overflow).
      const place = (g: { target?: string; level?: string; point?: [number, number] } | undefined) =>
        g === undefined ? undefined : g.target ?? (g.point ? JSON.stringify([g.level, g.point]) : undefined);
      for (const v of visitors) {
        // Visitor agenda (spec §9 visitor wait, owner 2026-10-18): [reception counter, lobby wait (collect), host's place].
        expect(v.agenda.length, `seed ${seed}`).toBeGreaterThanOrEqual(3);
        expect(v.agenda[1].collect, `seed ${seed}`).toBe(true);
        const desk = place(v.agenda[2]);
        expect(desk, `seed ${seed}`).toBeDefined();
        // The visited place belongs to the visitor's own host, an occupant who is present at some point.
        expect(v.host, `seed ${seed}`).toBeDefined();
        const host = pop.actors[v.host!];
        expect(host.role, `seed ${seed} host ${v.host}`).toBe('occupant');
        expect(host.agenda.length, `seed ${seed} host ${v.host}`).toBeGreaterThan(0);
        expect(host.agenda.some((g) => !g.exit && place(g) === desk), `seed ${seed} host ${v.host} desk ${desk}`).toBe(true);
        // As before: some present occupant holds that place (the host is one).
        expect(occupants.some((o) => o.agenda.length > 0 && o.agenda.some((g) => !g.exit && place(g) === desk)), `seed ${seed} desk ${desk}`).toBe(true);
      }
    }
    // P = 20, peak presence 18 (NECB-A 0.9) ⇒ 2 occupants are never present on every seed; 2, 4, 5 drew one as a host and crashed.
    expect(absent).toEqual([1, 2, 3, 4, 5]);
  });
});
