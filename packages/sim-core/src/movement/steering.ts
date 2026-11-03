// Steering (architecture Layer C/D "crowd-dynamics movement", spec §5 step order, §7). v1 = route following on the
// string-pulled polyline with (1) speed = free speed × Kladek factor of the density around the actor at the previous
// step, (2) hard capacities: a move into a full density cell, through a door without a token, or onto a full stair
// waits (state 3), (3) elevator and service queues. No lateral avoidance: actors following one polyline may overlap
// in a queue (A: legibility checked at the P6 gate). All world bookkeeping here runs in step 3 (world pass).
import { dist, type Pt } from '../geom';
import type { RunConfig } from '../config';
import type { Plan } from '../plan/schema';
import type { Streams } from '../rng';
import type { EventRecord } from '../record/events';
import type { WalkGrid } from '../spatial/grid';
import { blockRho, buildDensity, cellCap, dcell, kladekFactor, stairLosFactor, type DensityGrid } from './density';
import { Doors } from './doors';
import { Elevators } from './elevator';
import { Q } from './queue';
import { Service } from './service';
import { Stairs } from './stairs';

/** The actor fields movement reads and writes (a subset of actor/fsm Actor). */
export interface Mover {
  id: number; state: number; level: number; x: number; y: number; s: number;
  q_kind: number; q_ref: number; q_join: number; svc_steps: number; svc_rank: number;
  /** Density cell the actor is counted in now (−1 = not counted) and at the last world pass. Derived, not keyframed. */
  dc: number; dc_prev: number; dc_level: number;
  /** Vertical link the actor is on (state 5), −1 otherwise. Derived. */
  on_link: number;
}

/** Counted in the density grid: present on the floor (not inactive, riding, on a stair, or waiting at an elevator stop — A: lobby waiting area). */
export const counted = (a: Mover) => a.state !== 0 && a.state !== 4 && a.state !== 5 && a.state !== 8 && a.q_kind !== Q.elevator;

/** Gridlock escape (A): an actor held by a full cell for this long may enter it (warning W_GRIDLOCK). */
export const GRIDLOCK_S = 30;

export interface WalkStep { seg_i: number; s: number; x: number; y: number; heading: number; used: number; left: number; end: boolean; pts: Pt[] }

/** Advance distance d along a polyline from (seg_i, s), without side effects. `pts` = vertices passed + end point. */
export function walkAlong(poly: Pt[], seg_i: number, s: number, d: number, x: number, y: number, heading: number): WalkStep {
  const pts: Pt[] = [];
  let used = 0;
  while (seg_i < poly.length - 1) {
    const q0 = poly[seg_i], q1 = poly[seg_i + 1], L = dist(q0, q1), rem = L - s;
    heading = Math.atan2(q1[1] - q0[1], q1[0] - q0[0]);
    if (d < rem - 1e-12) {
      s += d; used += d;
      const f = s / L;
      x = q0[0] + (q1[0] - q0[0]) * f; y = q0[1] + (q1[1] - q0[1]) * f;
      pts.push([x, y]);
      return { seg_i, s, x, y, heading, used, left: 0, end: false, pts };
    }
    d -= rem; used += rem; seg_i++; s = 0; x = q1[0]; y = q1[1];
    pts.push(q1);
  }
  return { seg_i, s, x, y, heading, used, left: d, end: true, pts };
}

/** Distance left on a polyline from (seg_i, s). */
export function remaining(poly: Pt[], seg_i: number, s: number): number {
  let r = -s;
  for (let k = seg_i; k < poly.length - 1; k++) r += dist(poly[k], poly[k + 1]);
  return Math.max(0, r);
}

export class Movement {
  readonly dens: DensityGrid[];
  readonly doors: Doors;
  readonly stairs: Stairs;
  readonly elev: Elevators;
  readonly svc: Service;
  readonly linkIndex: Map<string, number>;
  private config: RunConfig;
  private cap: number;

  constructor(plan: Plan, config: RunConfig, grids: WalkGrid[], streams: Streams, dt: number, defaultInterval: number) {
    this.config = config; this.cap = config.parameters.density.corridor_cap;
    this.dens = grids.map((g) => buildDensity(g, config.run.density_cell_m));
    this.doors = new Doors(plan, config, dt);
    this.stairs = new Stairs(plan, config);
    this.elev = new Elevators(plan, defaultInterval, config.parameters.elevator.wait_factor, streams.arrivals);
    this.svc = new Service(plan, streams.dwell);
    this.linkIndex = new Map(plan.vertical_links.map((v, i) => [v.id, i]));
  }

  /** Kladek factor for a walking actor at its current cell, from the previous step's grid with itself excluded. */
  walkFactor(a: Mover): number {
    const d = this.dens[a.level], i = dcell(d, a.x, a.y);
    let self = 0;
    if (a.dc_prev >= 0 && i >= 0) {
      const dx = Math.abs((a.dc_prev % d.nx) - (i % d.nx)), dy = Math.abs(Math.floor(a.dc_prev / d.nx) - Math.floor(i / d.nx));
      if (dx <= 1 && dy <= 1) self = 1;
    }
    return kladekFactor(blockRho(d, i, self), this.config.parameters.kladek);
  }

  /** LOS factor of a steps crossing (§1.2: the P4 stair LOS factor applies) from the previous step's density around the actor (held actors are not counted, so no self). */
  thresholdLos(a: Mover): number {
    const d = this.dens[a.level];
    return stairLosFactor(blockRho(d, dcell(d, a.x, a.y), 0), this.config.parameters);
  }

  /** May the actor move to (x, y) on its level? Moving inside its own cell always may; a new cell must hold fewer than its cap. */
  admits(a: Mover, x: number, y: number): boolean {
    const d = this.dens[a.level], i = dcell(d, x, y);
    if (i < 0 || (i === a.dc && a.dc_level === a.level)) return true;
    return d.count[i] < cellCap(d, i, this.cap);
  }

  /** Re-count one actor after it moved or changed state. */
  relocate(a: Mover) {
    const i = counted(a) ? dcell(this.dens[a.level], a.x, a.y) : -1;
    if (i === a.dc && (i < 0 || a.dc_level === a.level)) return;
    this.uncount(a);
    if (i >= 0) { this.dens[a.level].count[i]++; a.dc = i; a.dc_level = a.level; }
  }

  /** Remove the actor from the live count (before a level change, departure or stair entry). */
  uncount(a: Mover) {
    if (a.dc >= 0) this.dens[a.dc_level].count[a.dc]--;
    a.dc = -1;
  }

  /** World pass: full recount (live + previous-step copies) of the density grids and stair links. */
  recount(actors: Mover[], stairLink: (a: Mover) => number) {
    for (const d of this.dens) d.count.fill(0);
    this.stairs.count.fill(0);
    for (const a of actors) {
      a.dc = -1; a.dc_prev = -1; a.on_link = -1;
      if (a.state === 5) { a.on_link = stairLink(a); if (a.on_link >= 0) this.stairs.count[a.on_link]++; continue; }
      if (!counted(a)) continue;
      const i = dcell(this.dens[a.level], a.x, a.y);
      if (i < 0) continue;
      this.dens[a.level].count[i]++; a.dc = i; a.dc_prev = i; a.dc_level = a.level;
    }
    for (const d of this.dens) d.prev.set(d.count);
    this.stairs.prev.set(this.stairs.count);
  }

  /** Queue lengths at the snapshot tick (spec §10): service points, elevator stops, doors and stairs with anyone waiting. */
  queueLengths(plan: Plan, actors: Mover[]): Record<string, number> {
    const out: Record<string, number> = { ...this.svc.lengths(actors), ...this.elev.lengths(actors) };
    for (const a of actors) {
      if (a.q_kind === Q.door) { const id = plan.doors[a.q_ref].id; out[id] = (out[id] ?? 0) + 1; }
      if (a.q_kind === Q.stair) { const id = plan.vertical_links[a.q_ref].id; out[id] = (out[id] ?? 0) + 1; }
    }
    return out;
  }

  serialize(): number[] { return [...this.doors.serialize(), ...this.elev.serialize(), ...this.svc.serialize()]; }
  restore(v: ArrayLike<number>, o: number): number { return this.svc.restore(v, this.elev.restore(v, this.doors.restore(v, o))); }
}
