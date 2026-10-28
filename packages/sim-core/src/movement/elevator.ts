// Elevator wait model (spec §2.1 `elevator`, §12; CLAUDE.md "simple wait model": wait 0.5–0.6 × interval, default 0.55,
// + car capacity). Each dispatch group (a lift bank, spec §7.1) sees cars arrive with headways of mean `interval_s`, the
// whole-bank interval (owner 2026-10-24); its cars serve the arrivals in rotation, so each car comes every N × interval.
// A car boards up to `car_capacity` waiting riders in FIFO order. Random incidence on a renewal process gives a mean wait of H/2 × (1 + CV²) (D), so the
// headways are drawn uniform on H × [1 − a, 1 + a] with CV² = a²/3 = 2 × wait_factor − 1: wait_factor 0.55 → a = 0.548,
// mean wait 0.55 × H (A: dispatch bunching as headway spread). Draws on the `arrivals` stream (unused after population
// generation): one phase per group in the order of its first member stop, then one headway per group arrival; a one-car
// group draws exactly as a single stop did before.
import type { Plan } from '../plan/schema';
import type { Xoshiro128 } from '../rng';
import type { EventRecord } from '../record/events';
import { timeAt } from '../clock';
import { fifo, Q } from './queue';

export interface Rider { id: number; q_kind: number; q_ref: number; q_join: number; state: number; s: number; elevator_to_level?: number }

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
  private plan: Plan;
  /** Dispatch groups (spec §7.1, derived): member stops in plan link/stop order. */
  readonly groups: number[][] = [];
  /** Group index of each stop. */
  readonly group: Int32Array;
  /** Whole-bank interval of each group: the smallest member value (W_BANK_INTERVAL when they differ, A). */
  readonly groupInterval: number[] = [];

  constructor(plan: Plan, defaultInterval: number, waitFactor: number, rng: Xoshiro128) {
    this.plan=plan;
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
    // Dispatch group: same level, same loaded stop room, same set of stop levels (owner 2026-10-24, lift bank).
    const byKey = new Map<string, number[]>();
    this.stops.forEach((st, i) => {
      const key = groupKey(plan, st.link, plan.levels[st.level].id);
      (byKey.get(key) ?? byKey.set(key, []).get(key)!).push(i);
    });
    this.group = new Int32Array(this.stops.length);
    for (const members of byKey.values()) {
      const g = this.groups.length;
      this.groups.push(members);
      for (const i of members) this.group[i] = g;
      this.groupInterval.push(Math.min(...members.map((i) => this.stops[i].interval_s)));
    }
    // State (§7.1): the group's next arrival sits on the due member's clock, +Infinity on the others (keyframe v7).
    this.next = new Float64Array(this.stops.length).fill(Infinity);
    this.groups.forEach((members, g) => { this.next[members[0]] = this.rng.float() * this.groupInterval[g]; });
    this.released = new Int32Array(this.stops.length);
  }

  stopOf(link: number, level: number): number { return this.byLinkLevel.get(`${link}:${level}`) ?? -1; }

  /** A stop of `stop`'s group holding released arrival places this step, or -1: any car of the bank releases arrivals
   *  of every elevator entrance of its group (§7.1 arrival release, D). */
  releasedIn(stop: number): number {
    for (const i of this.groups[this.group[stop]]) if (this.released[i] > 0) return i;
    return -1;
  }

  private headway(H: number) { return H * (1 + this.spread * (2 * this.rng.float() - 1)); }

  /** Same origin lobby and same destination lobby; a car serving another room/floor is not interchangeable. */
  private eligible(a: Rider, candidate: number) {
    if(a.q_ref===candidate)return true;
    const representative=this.stops[a.q_ref], car=this.stops[candidate];
    if(!representative || representative.level!==car.level)return false;
    const level=this.plan.levels[car.level].id;
    const original=this.plan.vertical_links[representative.link], other=this.plan.vertical_links[car.link];
    const origin=original.stops.find(s=>s.level===level), candidateOrigin=other.stops.find(s=>s.level===level);
    if(!origin || !candidateOrigin || origin.room!==candidateOrigin.room)return false;
    const destination=a.elevator_to_level ?? -1;
    if(destination<0)return true;
    const id=this.plan.levels[destination].id;
    const target=original.stops.find(s=>s.level===id), candidateTarget=other.stops.find(s=>s.level===id);
    return !!target && !!candidateTarget && target.room===candidateTarget.room;
  }

  /** World pass at sim time t: cars due at a stop board its queue (FIFO, ≤ capacity); boarded riders ride from the next step. */
  step<T extends Rider>(t: number, step: number, dt: number, riders: T[], events: EventRecord[], onBoard?: (rider:T, stop:number)=>void) {
    let waiting: T[] | null = null;
    this.released.fill(0);
    for (;;) {
      // Scheduled time, not array iteration, decides who arrived first within this world pass.
      let si=-1;
      for(let i=0;i<this.stops.length;i++)if(this.next[i]<=t+1e-9&&(si<0||this.next[i]<this.next[si]))si=i;
      if(si<0)break;
        this.released[si] = this.stops[si].capacity;
        waiting ??= riders.filter((a) => a.q_kind === Q.elevator);
        const q = fifo(waiting.filter((a) => a.q_kind === Q.elevator && this.eligible(a,si))).slice(0, this.stops[si].capacity);
        for (const a of q) {
          events.push({ kind: 'queue', queue: this.stops[si].key, actor: a.id, t_join: timeAt(a.q_join, dt), t_served: timeAt(step, dt) });
          a.q_ref=si; a.q_kind = Q.riding; a.state = 4; a.s = 0;
          onBoard?.(a,si);
        }
        // Rotation: the next group arrival goes to the following member (one-car group: the same car, as before).
        const g = this.group[si], members = this.groups[g];
        if (members.length === 1) this.next[si] += this.headway(this.groupInterval[g]);
        else {
          const due = this.next[si];
          this.next[si] = Infinity;
          this.next[members[(members.indexOf(si) + 1) % members.length]] = due + this.headway(this.groupInterval[g]);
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

/** Dispatch-group key of an elevator link's stop on a level (spec §7.1): level, loaded stop room, set of stop levels. */
export function groupKey(plan: Pick<Plan, 'vertical_links'>, link: number, level: string): string {
  const v = plan.vertical_links[link];
  return `${level}|${v.stops.find((x) => x.level === level)!.room}|${v.stops.map((x) => x.level).sort().join(',')}`;
}
