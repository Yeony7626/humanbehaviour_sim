// Elevator wait model (spec §2.1 `elevator`, §12; CLAUDE.md "simple wait model": wait 0.5–0.6 × interval, default 0.55,
// + car capacity). Each stop sees cars arrive with headways of mean `interval_s`; a car boards up to `car_capacity`
// waiting riders in FIFO order. Random incidence on a renewal process gives a mean wait of H/2 × (1 + CV²) (D), so the
// headways are drawn uniform on H × [1 − a, 1 + a] with CV² = a²/3 = 2 × wait_factor − 1: wait_factor 0.55 → a = 0.548,
// mean wait 0.55 × H (A: dispatch bunching as headway spread). Draws on the `arrivals` stream (unused after population
// generation), stop by stop in plan order.
import type { Plan } from '../plan/schema';
import type { Xoshiro128 } from '../rng';
import type { EventRecord } from '../record/events';
import { timeAt } from '../clock';
import { fifo, Q } from './queue';

export interface Rider { id: number; q_kind: number; q_ref: number; q_join: number; state: number; s: number }

export interface Stop { link: number; level: number; key: string; interval_s: number; capacity: number }

export class Elevators {
  readonly stops: Stop[] = [];
  /** Next car arrival [sim s] per stop. */
  next: Float64Array;
  /**
   * Places for people arriving by car at each stop, opened by a car at this world pass and usable by spawns in the next
   * step only: elevator-kind entrances release arrivals in batches ≤ car_capacity at the car headway (spec §1.3 rule 4).
   */
  released: Int32Array;
  private spread: number;
  private rng: Xoshiro128;
  private byLinkLevel = new Map<string, number>();

  constructor(plan: Plan, defaultInterval: number, waitFactor: number, rng: Xoshiro128) {
    this.rng = rng;
    this.spread = Math.min(1, Math.sqrt(3 * Math.max(0, 2 * waitFactor - 1)));
    plan.vertical_links.forEach((v, li) => {
      if (v.type !== 'elevator') return;
      for (const s of v.stops) {
        const level = plan.levels.findIndex((l) => l.id === s.level);
        this.byLinkLevel.set(`${li}:${level}`, this.stops.length);
        this.stops.push({ link: li, level, key: `${v.id}:${s.level}`, interval_s: v.elevator!.interval_s ?? defaultInterval, capacity: v.elevator!.car_capacity });
      }
    });
    this.next = Float64Array.from(this.stops, (s) => this.rng.float() * s.interval_s);
    this.released = new Int32Array(this.stops.length);
  }

  stopOf(link: number, level: number): number { return this.byLinkLevel.get(`${link}:${level}`) ?? -1; }

  private headway(H: number) { return H * (1 + this.spread * (2 * this.rng.float() - 1)); }

  /** World pass at sim time t: cars due at a stop board its queue (FIFO, ≤ capacity); boarded riders ride from the next step. */
  step(t: number, step: number, dt: number, riders: Rider[], events: EventRecord[]) {
    let waiting: Rider[] | null = null;
    this.released.fill(0);
    for (let si = 0; si < this.stops.length; si++) {
      while (this.next[si] <= t + 1e-9) {
        this.released[si] = this.stops[si].capacity;
        waiting ??= riders.filter((a) => a.q_kind === Q.elevator);
        const q = fifo(waiting.filter((a) => a.q_ref === si && a.q_kind === Q.elevator)).slice(0, this.stops[si].capacity);
        for (const a of q) {
          events.push({ kind: 'queue', queue: this.stops[si].key, actor: a.id, t_join: timeAt(a.q_join, dt), t_served: timeAt(step, dt) });
          a.q_kind = Q.riding; a.state = 4; a.s = 0;
        }
        this.next[si] += this.headway(this.stops[si].interval_s);
      }
    }
  }

  /** Riders waiting per stop (snapshot queue lengths, spec §10). */
  lengths(riders: Rider[]): Record<string, number> {
    const out: Record<string, number> = {};
    for (const s of this.stops) out[s.key] = 0;
    for (const a of riders) if (a.q_kind === Q.elevator) out[this.stops[a.q_ref].key]++;
    return out;
  }

  serialize(): number[] { return [...this.next, ...this.released]; }
  restore(v: ArrayLike<number>, o: number): number {
    for (let i = 0; i < this.next.length; i++) this.next[i] = v[o++];
    for (let i = 0; i < this.released.length; i++) this.released[i] = v[o++];
    return o;
  }
}
