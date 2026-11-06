import type { Plan, Pt } from '@behavior-sim/sim-core';

/** Shaft footprints written by the native import (bridge `building.py` / `convert.py`): the lift car room's outline. */
const SHAFT_PREFIX = 'web-review-lift-shaft-';
/** A stop point is the landing in front of the lift door; its shaft is the nearest shaft outline within this reach. */
const SHAFT_REACH_M = 2.5;

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** The source shaft outline for a lift stop on this level, or null when the plan has none (drawn or PDF plans). */
export function liftShaft(plan: Plan, levelId: string, point: Pt): Pt[] | null {
  let best: Pt[] | null = null, bestD = SHAFT_REACH_M;
  for (const o of plan.obstacles) {
    if (o.level !== levelId || !o.id.startsWith(SHAFT_PREFIX) || !o.polygon || o.polygon.length < 3) continue;
    const poly = o.polygon as Pt[];
    const d = Math.min(...poly.map((a, i) => segDist(point, a, poly[(i + 1) % poly.length])));
    if (d < bestD) { bestD = d; best = poly; }
  }
  return best;
}
