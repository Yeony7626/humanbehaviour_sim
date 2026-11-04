// Encounter detector (spec §10): world pass, spatial hash of r_m cells per level, pairs (a < b) within r_m.
// planned = same active event · chance = both stationary, no shared event, mutually facing, contact for T_s ·
// co-presence = every other pair in range · candidate = a moving actor passing a stationary one with line of sight.
// Pure over per-actor snapshots, so the sim and a hand-written log (fixtures/logs) run the same code.
// Assumptions (A): actors queued, riding or on a stair (states 3–5) take part in no encounter; a chance record starts
// when the pair is recognised (contact start + T_s), and its first T_s are not also recorded as co-presence; a pair's
// record is emitted when its episode ends (kind change, separation, or `flush` at the end of the run).
import type { EventRecord, Posture } from '../record/events';

export interface EncActor { id: number; x: number; y: number; level: number; heading: number; state: number; event: number }
export interface EncParams { r_m: number; T_s: number; facing_deg: number }
export type EncKind = 'planned' | 'chance' | 'copresence' | 'candidate';

const NONE = 0, PLANNED = 1, CHANCE = 2, COPRESENCE = 3, PENDING = 4; // PENDING = co-presence that may become chance
const KIND_NAME = ['', 'planned', 'chance', 'copresence', 'copresence'] as const;
const KEY = 1 << 20;

interface Pair {
  a: number; b: number; kind: number; t0: number; since: number; miss: number; cand: number;
  cell: number; level: number; pa: number; pb: number; seen: number;
}

const stationary = (s: number) => s === 6 || s === 7;
const moving = (s: number) => s === 1 || s === 2;
const excluded = (s: number) => s === 0 || s === 3 || s === 4 || s === 5 || s === 8;
const posture = (s: number): Posture => (s === 6 ? 'sitting' : 'standing');

/** |angle between heading h and the direction p → q| ≤ limit [rad]. */
function faces(h: number, p: EncActor, q: EncActor, limit: number) {
  let d = Math.atan2(q.y - p.y, q.x - p.x) - h;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return Math.abs(d) <= limit + 1e-9;
}

export class EncounterDetector {
  readonly pairs = new Map<number, Pair>();
  /** Per actor id: in a planned / chance / co-presence pair with both stationary at the last step (observer code "interacting"). */
  interacting = new Uint8Array(0);
  private p: EncParams;
  private dt: number;
  private levels: string[];
  private los: (level: number, a: EncActor, b: EncActor) => boolean;
  private cellOf: (level: number, x: number, y: number) => number;

  /** §9.1 C5 privacy (owner 2026-11-03, A): actors this returns true for (located in a wc room) take part in no encounter. */
  private skip: ((a: EncActor) => boolean) | undefined;

  constructor(p: EncParams, dt: number, levels: string[], los?: (level: number, a: EncActor, b: EncActor) => boolean, cellOf?: (level: number, x: number, y: number) => number, skip?: (a: EncActor) => boolean) {
    this.p = p; this.dt = dt; this.levels = levels;
    this.los = los ?? (() => true); this.cellOf = cellOf ?? (() => -1); this.skip = skip;
  }

  private emit(pr: Pair, kind: number, t1: number, out: EventRecord[]) {
    if (kind === NONE) return;
    out.push({
      kind: 'encounter', encounter: KIND_NAME[kind] as EncKind, a: pr.a, b: pr.b, t0: pr.t0 * this.dt, t1: t1 * this.dt,
      cell: pr.cell, level: this.levels[pr.level] ?? String(pr.level), posture_a: posture(pr.pa), posture_b: posture(pr.pb),
    });
  }

  private emitCand(pr: Pair, t1: number, out: EventRecord[]) {
    out.push({
      kind: 'encounter', encounter: 'candidate', a: pr.a, b: pr.b, t0: pr.cand * this.dt, t1: t1 * this.dt,
      cell: pr.cell, level: this.levels[pr.level] ?? String(pr.level), posture_a: posture(pr.pa), posture_b: posture(pr.pb),
    });
  }

  /** Classify step n. `actors` indexed by id. */
  step(n: number, actors: EncActor[], out: EventRecord[]) {
    const r = this.p.r_m, r2 = r * r, lim = (this.p.facing_deg * Math.PI) / 180, T = Math.round(this.p.T_s / this.dt);
    if (this.interacting.length !== actors.length) this.interacting = new Uint8Array(actors.length);
    this.interacting.fill(0);
    // Spatial hash (cell = r) per level.
    const hash = new Map<string, number[]>();
    const gone = this.skip ? actors.map((a) => excluded(a.state) || this.skip!(a)) : null;
    const isOut = (a: EncActor) => (gone ? gone[a.id] : excluded(a.state));
    for (const a of actors) {
      if (isOut(a)) continue;
      const k = `${a.level}:${Math.floor(a.x / r)}:${Math.floor(a.y / r)}`;
      (hash.get(k) ?? hash.set(k, []).get(k)!).push(a.id);
    }
    for (const a of actors) {
      if (isOut(a)) continue;
      const cx = Math.floor(a.x / r), cy = Math.floor(a.y / r);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          for (const j of hash.get(`${a.level}:${cx + dx}:${cy + dy}`) ?? []) {
            if (j <= a.id) continue;
            const b = actors[j];
            if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 > r2 + 1e-12) continue;
            this.classify(n, a, b, T, lim, out);
          }
    }
    // Pairs not in range this step end.
    for (const [key, pr] of this.pairs) {
      if (pr.seen === n) continue;
      this.emit(pr, pr.kind === PENDING ? COPRESENCE : pr.kind, n, out);
      if (pr.cand >= 0) this.emitCand(pr, n, out);
      this.pairs.delete(key);
    }
  }

  private classify(n: number, a: EncActor, b: EncActor, T: number, lim: number, out: EventRecord[]) {
    const key = a.id * KEY + b.id;
    let pr = this.pairs.get(key);
    if (!pr) {
      pr = { a: a.id, b: b.id, kind: NONE, t0: n, since: -1, miss: 0, cand: -1, cell: this.cellOf(a.level, (a.x + b.x) / 2, (a.y + b.y) / 2), level: a.level, pa: a.state, pb: b.state, seen: n };
      this.pairs.set(key, pr);
    }
    pr.seen = n;
    const planned = a.event >= 0 && a.event === b.event;
    const eligible = !planned && stationary(a.state) && stationary(b.state) && faces(a.heading, a, b, lim) && faces(b.heading, b, a, lim);
    if (eligible) { pr.miss = 0; if (pr.since < 0) pr.since = n; }
    else if (++pr.miss > 1) pr.since = -1;
    let kind: number;
    if (planned) kind = PLANNED;
    else if (pr.since >= 0) kind = pr.kind === CHANCE || n - pr.since >= T ? CHANCE : PENDING;
    else kind = COPRESENCE;
    if (kind !== pr.kind) {
      if (pr.kind === PENDING && kind === COPRESENCE) pr.kind = COPRESENCE; // the pending time was co-presence all along
      else {
        if (!(pr.kind === PENDING && kind === CHANCE)) this.emit(pr, pr.kind === PENDING ? COPRESENCE : pr.kind, n, out);
        pr.kind = kind; pr.t0 = n; pr.pa = a.state; pr.pb = b.state; pr.cell = this.cellOf(a.level, (a.x + b.x) / 2, (a.y + b.y) / 2);
      }
    }
    // Recruitment candidate (§10 rule 4): moving past stationary, grid line of sight.
    const cand = ((moving(a.state) && stationary(b.state)) || (moving(b.state) && stationary(a.state))) && this.los(a.level, a, b);
    if (cand && pr.cand < 0) pr.cand = n;
    else if (!cand && pr.cand >= 0) { this.emitCand(pr, n, out); pr.cand = -1; }
    if (stationary(a.state) && stationary(b.state)) { this.interacting[a.id] = 1; this.interacting[b.id] = 1; }
  }

  /** Emit every open episode with t1 = n (end of run). */
  flush(n: number, out: EventRecord[]) {
    for (const pr of this.pairs.values()) {
      this.emit(pr, pr.kind === PENDING ? COPRESENCE : pr.kind, n, out);
      if (pr.cand >= 0) this.emitCand(pr, n, out);
    }
    this.pairs.clear();
  }

  /** Current kind of a pair ('' if none). */
  kindOf(a: number, b: number): string {
    const pr = this.pairs.get(Math.min(a, b) * KEY + Math.max(a, b));
    return pr ? KIND_NAME[pr.kind] : '';
  }

  serialize(): number[] {
    const out = [this.pairs.size];
    for (const p of this.pairs.values()) out.push(p.a, p.b, p.kind, p.t0, p.since, p.miss, p.cand, p.cell, p.level, p.pa, p.pb, p.seen);
    return out;
  }

  restore(v: ArrayLike<number>, o: number): number {
    this.pairs.clear();
    const n = v[o++];
    for (let i = 0; i < n; i++) {
      const p: Pair = { a: v[o++], b: v[o++], kind: v[o++], t0: v[o++], since: v[o++], miss: v[o++], cand: v[o++], cell: v[o++], level: v[o++], pa: v[o++], pb: v[o++], seen: v[o++] };
      this.pairs.set(p.a * KEY + p.b, p);
    }
    return o;
  }
}
