// Service queues (spec §1.2 `service_points`, §10 `queue` records). A non-staff actor whose goal is a service point's
// counter joins that point's FIFO queue when it comes within 0.5 m × (queue length + 1) of the counter along its path
// (A: queue spacing 0.5 m; the queue forms along the approach path, so it never leaves the walkable route) or reaches
// it. The world pass gives each free server the queue head; the head walks on to the counter and is served for a time
// drawn from `service_time` on the `dwell` stream. Staff standing at the counter are the servers, not customers (A).
// A head stopped on that walk (full cell, door token) keeps its server and is never re-queued; a full counter cell is
// entered by the gridlock escape (actor/fsm.ts `hold`).
import { stepsOf, timeAt } from '../clock';
import type { Plan } from '../plan/schema';
import type { Xoshiro128 } from '../rng';
import type { EventRecord } from '../record/events';
import { fifo, Q } from './queue';
import { fixtureGroups, type FixtureGroup } from '../plan/fixtures';

export interface Customer { id: number; q_kind: number; q_ref: number; q_join: number; state: number; svc_steps: number; /** 0-based FIFO place while waiting (derived each world pass). */ svc_rank: number }

export const QUEUE_SPACING_M = 0.5; // A

/**
 * Fixture groups (owner 2026-11-03, model fixes §9.1 C5, §5) behave as service points with one server per fixture, each at
 * its own target: indices points.length + g, serialised after the stated points; the queue is named "<room id>/<kind>". A
 * fixture use draws nothing from `dwell` (svc_steps = Infinity: the event layer ends the use).
 */
export class Service {
  readonly points: Plan['service_points'];
  readonly groups: FixtureGroup[];
  /** Queue name per index (stated points, then groups). */
  readonly ids: string[];
  /** target index → service point index (a counter, or any fixture of a group). */
  readonly byTarget = new Map<number, number>();
  /** Actor id per server slot (−1 free), per service point. */
  servers: Int32Array[];
  /** Waiting count per point at the last world pass (join distance). */
  waiting: Int32Array;
  private rng: Xoshiro128;

  constructor(plan: Plan, rng: Xoshiro128) {
    this.rng = rng; this.points = plan.service_points; this.groups = fixtureGroups(plan);
    this.ids = [...plan.service_points.map((sp) => sp.id), ...this.groups.map((g) => g.id)];
    plan.service_points.forEach((sp, i) => this.byTarget.set(plan.targets.findIndex((t) => t.id === sp.target), i));
    this.groups.forEach((g, k) => { for (const t of g.fixtures) this.byTarget.set(t, this.points.length + k); });
    this.servers = [...plan.service_points.map((sp) => new Int32Array(sp.servers).fill(-1)), ...this.groups.map((g) => new Int32Array(g.fixtures.length).fill(-1))];
    this.waiting = new Int32Array(this.ids.length);
  }

  /** The fixture group of service index i (undefined for a stated point). */
  groupOf(i: number): FixtureGroup | undefined { return i >= this.points.length ? this.groups[i - this.points.length] : undefined; }

  /** Path distance from the counter at which an approaching customer joins point i's queue. */
  joinDistance(i: number) { return QUEUE_SPACING_M * (this.waiting[i] + 1); }

  private draw(i: number): number {
    const st = this.points[i].service_time, u = this.rng.float();
    if (st.dist === 'const') return st.mean_s;
    if (st.dist === 'exp') return -st.mean_s * Math.log(1 - u);
    const cv = (st.sd_s ?? st.mean_s) / st.mean_s, s2 = Math.log(1 + cv * cv); // lognormal with the given mean and sd
    const z = Math.sqrt(-2 * Math.log(1 - u)) * Math.cos(2 * Math.PI * this.rng.float());
    return Math.exp(Math.log(st.mean_s) - s2 / 2 + Math.sqrt(s2) * z);
  }

  /** World pass: release servers whose customer finished, give free servers the queue heads (FIFO). */
  step(step: number, dt: number, actors: Customer[], events: EventRecord[], release: (a: Customer) => void) {
    for (let i = 0; i < this.ids.length; i++) {
      const slots = this.servers[i];
      for (let k = 0; k < slots.length; k++) if (slots[k] >= 0 && actors[slots[k]].q_kind !== Q.served) slots[k] = -1;
      const queue = fifo(actors.filter((a) => a.q_kind === Q.service && a.q_ref === i));
      for (let k = 0; k < slots.length && queue.length; k++) {
        if (slots[k] >= 0) continue;
        const a = queue.shift()!;
        slots[k] = a.id;
        events.push({ kind: 'queue', queue: this.ids[i], actor: a.id, t_join: timeAt(a.q_join, dt), t_served: timeAt(step, dt) });
        a.q_kind = Q.served; a.svc_steps = i >= this.points.length ? Infinity : Math.max(1, stepsOf(this.draw(i), dt));
        release(a);
      }
      this.waiting[i] = queue.length;
    }
    this.rank(actors);
  }

  /** FIFO place of every waiter (join step, then id); also run after a keyframe restore. */
  rank(actors: Customer[]) {
    const next = new Int32Array(this.ids.length);
    for (const a of fifo(actors.filter((x) => x.q_kind === Q.service))) a.svc_rank = next[a.q_ref]++;
  }

  lengths(actors: Customer[]): Record<string, number> {
    const out: Record<string, number> = {};
    for (const id of this.ids) out[id] = 0;
    for (const a of actors) if (a.q_kind === Q.service) out[this.ids[a.q_ref]]++;
    return out;
  }

  serialize(): number[] { return [...this.waiting, ...this.servers.flatMap((s) => [...s])]; }
  restore(v: ArrayLike<number>, o: number): number {
    for (let i = 0; i < this.waiting.length; i++) this.waiting[i] = v[o++];
    for (const s of this.servers) for (let k = 0; k < s.length; k++) s[k] = v[o++];
    return o;
  }
}
