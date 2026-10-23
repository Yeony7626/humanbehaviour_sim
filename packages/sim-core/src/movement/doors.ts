// Door capacity (spec §2.1 `door`, S8): each door passes at most rate × width persons per second. Token bucket per door:
// +rate × width × dt per step; a crossing spends one token. Credit above 1 is kept only while someone is waiting at the
// door, so a queue drains at exactly the configured rate and an idle door never bursts (D). Crossing = the same
// predicate as the `door_crossing` record: a move piece intersects the door segment and does not end on it.
import { distPointSeg, segIntersect, type Pt } from '../geom';
import type { RunConfig } from '../config';
import type { Door, Plan } from '../plan/schema';
import { isDoorKind } from '../plan/thresholds';

/** Configured rate [P/m/s]: 2.2 if the leaf swings into the path, else 2.0 when any profile has impaired share ≥ 0.05, else 2.25; ceiling 3.1 (S8). */
export function doorRate(d: Door, config: RunConfig): number {
  const p = config.parameters.door;
  const impaired = config.profiles.some((x) => x.mobility.impaired_share >= 0.05);
  return Math.min(p.ceiling, d.leaf_into_path ? p.rate_leaf_into_path : impaired ? p.rate_impaired : p.rate_p_per_m_s);
}

/** A move piece ending this close to a door ends on it (route vertices and spawn points lie exactly on door segments). */
const ON_DOOR = 1e-9;

export class Doors {
  readonly doors: Door[];
  readonly byLevel: number[][];
  /** Tokens added per step. */
  readonly perStep: Float64Array;
  credit: Float64Array;
  /** 1 for a door (kind "door"): capacity bucket and door `queue` records; an opening, steps or ramp has no cap (§1.2). */
  readonly capped: Uint8Array;
  private demand: Uint8Array;

  constructor(plan: Plan, config: RunConfig, dt: number) {
    this.doors = plan.doors;
    this.byLevel = plan.levels.map((l) => plan.doors.flatMap((d, i) => (d.level === l.id ? [i] : [])));
    this.perStep = Float64Array.from(plan.doors, (d) => doorRate(d, config) * d.width_m * dt);
    this.credit = new Float64Array(plan.doors.length).fill(1);
    this.demand = new Uint8Array(plan.doors.length);
    this.capped = Uint8Array.from(plan.doors, (d) => (isDoorKind(d) ? 1 : 0));
  }

  index(id: string) { return this.doors.findIndex((d) => d.id === id); }

  /** [door index, piece index] for every door crossed by the move pieces p[0] → p[1] → … on a level, in order. */
  crossed(level: number, pts: Pt[]): [number, number][] {
    const out: [number, number][] = [];
    for (let k = 0; k + 1 < pts.length; k++) {
      const p0 = pts[k], p1 = pts[k + 1];
      if (p0[0] === p1[0] && p0[1] === p1[1]) continue;
      for (const i of this.byLevel[level]) {
        const s = this.doors[i].segment;
        if (segIntersect([p0, p1], s) && distPointSeg(p1, s) > ON_DOOR) out.push([i, k]);
      }
    }
    return out;
  }

  /** All-or-nothing: spend one token per listed door crossing, or none (and mark the doors as having a waiting actor). */
  tryPass(list0: number[]): boolean {
    const list = list0.filter((i) => this.capped[i] === 1); // no cap on an opening, steps or ramp (§1.2)
    for (const i of list) this.demand[i] = 1;
    for (const i of list) if (this.credit[i] < list.filter((j) => j === i).length) return false;
    for (const i of list) this.credit[i] -= 1;
    return true;
  }

  /** World pass: refill; keep the excess over one token only for doors someone used or waited at this step. */
  refill() {
    for (let i = 0; i < this.credit.length; i++) {
      this.credit[i] += this.perStep[i];
      if (!this.demand[i]) this.credit[i] = Math.min(this.credit[i], 1);
      this.demand[i] = 0;
    }
  }

  serialize(): number[] { return [...this.credit]; }
  restore(v: ArrayLike<number>, o: number): number { for (let i = 0; i < this.credit.length; i++) this.credit[i] = v[o++]; this.demand.fill(0); return o; }
}
