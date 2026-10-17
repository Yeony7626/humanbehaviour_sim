import { describe, expect, it } from 'vitest';
import { createSim, decodeFrame, type PartialRunConfig, type Plan } from '../src/index';
import { load, raw } from './fixtures';

type P = [number, number];

// Independent of src/geom on purpose (same as the P1 gate): proper segment intersection, endpoints inclusive.
function cross(a: P, b: P, c: P, d: P): boolean {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (den === 0) return false;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9;
}
function distSeg(p: P, a: P, b: P): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Room boundary edges minus the parts that lie on a door segment: what no frame-to-frame move may cross. */
function nonDoorWalls(plan: Plan, level: string): [P, P][] {
  const doors = plan.doors.filter((d) => d.level === level).map((d) => d.segment as [P, P]);
  const out: [P, P][] = [];
  for (const r of plan.rooms.filter((r) => r.level === level))
    r.polygon.forEach((p, i) => {
      const q = r.polygon[(i + 1) % r.polygon.length] as P;
      // Split the edge at 5 cm; keep pieces whose midpoint is not on a door.
      const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.05));
      for (let k = 0; k < n; k++) {
        const a: P = [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n];
        const b: P = [p[0] + ((q[0] - p[0]) * (k + 1)) / n, p[1] + ((q[1] - p[1]) * (k + 1)) / n];
        const m: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (!doors.some(([u, v]) => distSeg(m, u, v) <= plan.epsilon_m)) out.push([a, b]);
      }
    });
  return out;
}

const SCRIPTS: Record<string, { agenda: any[]; record_every_steps: number }> = {
  'two-rooms-one-door': { agenda: [{ level: 'L00', point: [9, 2], dwell_s: 5 }], record_every_steps: 5 },
  'two-levels-one-stair': { agenda: [{ level: 'L01', point: [5, 3], dwell_s: 5 }], record_every_steps: 5 },
  // Turns through the corridor + stair + washroom: frames every step so chords cannot cut corners.
  'office-floor': { agenda: [{ target: 'L01-work-t0', dwell_s: 20 }, { level: 'L01', point: [27.5, 3], dwell_s: 10 }, { target: 'L00-counter', dwell_s: 5 }], record_every_steps: 1 },
  'residential-floor': { agenda: [{ target: 'u3-t0', dwell_s: 20 }], record_every_steps: 1 },
};

describe('P2 path', () => {
  it('path.never_crosses_wall', () => {
    for (const [name, s] of Object.entries(SCRIPTS)) {
      const f = raw(name), plan = load(f);
      const cfg: PartialRunConfig = {
        run: { seed: 7, duration_s: 300, walk_cell_m: f.meta.walk_cell_m ?? 0.25, record_every_steps: s.record_every_steps },
        population: { actors: [{ arrive_s: 0, agenda: s.agenda }] },
      };
      const sim = createSim(plan, cfg);
      while (!sim.done) sim.step();
      expect(sim.warnings.filter((w) => w.startsWith('W_NO_ROUTE')), name).toEqual([]);
      expect(sim.actors[0].goal_i, name).toBe(s.agenda.length); // completed the agenda and departed
      const walls = plan.levels.map((l) => nonDoorWalls(plan, l.id));
      const stops = plan.levels.map((l, li) => plan.vertical_links.flatMap((v) => v.stops.filter((x) => x.level === l.id).map((x) => ({ link: v.id, p: x.point as P, li }))));
      const vmax = 2.2 * s.record_every_steps * sim.dt + plan.epsilon_m; // farthest a frame can be from where its leg started
      let prev: ReturnType<typeof decodeFrame>['actors'][0] | undefined, checked = 0, changes = 0;
      for (let i = 0; i < sim.log.count; i++) {
        const a = decodeFrame(sim.log.frames, i, sim.max_actors).actors[0];
        if (prev && prev.state !== 0 && a.state !== 0) {
          if (prev.level === a.level) {
            const x0 = Math.min(prev.x, a.x) - 1e-6, x1 = Math.max(prev.x, a.x) + 1e-6, y0 = Math.min(prev.y, a.y) - 1e-6, y1 = Math.max(prev.y, a.y) + 1e-6;
            for (const [u, v] of walls[a.level]) {
              if (Math.max(u[0], v[0]) < x0 || Math.min(u[0], v[0]) > x1 || Math.max(u[1], v[1]) < y0 || Math.min(u[1], v[1]) > y1) continue;
              expect(cross([prev.x, prev.y], [a.x, a.y], u, v), `${name} frame ${i} ${[prev.x, prev.y]}→${[a.x, a.y]} crosses wall ${u}–${v}`).toBe(false);
            }
            checked++;
          } else {
            // Level change only at a link: last frame on the old level is at a stop; first on the new level came from the paired stop.
            changes++;
            const from = stops[prev.level].find((st) => Math.hypot(st.p[0] - prev!.x, st.p[1] - prev!.y) <= plan.epsilon_m);
            expect(from, `${name} frame ${i}: level change away from a stop`).toBeDefined();
            const to = stops[a.level].find((st) => st.link === from!.link)!;
            expect(Math.hypot(to.p[0] - a.x, to.p[1] - a.y), `${name} frame ${i}: not at the paired stop`).toBeLessThanOrEqual(vmax);
          }
        }
        prev = a;
      }
      expect(checked, name).toBeGreaterThan(10);
      if (name !== 'two-rooms-one-door') expect(changes, name).toBeGreaterThanOrEqual(2);
    }
  });
});
