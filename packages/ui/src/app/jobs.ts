// One job manager for every simulation the app runs (UX loop 1, R3): the design-review run set, the replay day, gaze,
// What-if re-runs, A/B and robustness all register here and show in one "Jobs" panel in the header, each with a plain
// name, a progress bar, an ETA and a Cancel button.
//
// ETA from measured throughput (R3b): every second the manager samples how many person-seconds each running job has
// simulated since the last sample (progress × its work) and keeps a smoothed rate per job and for all jobs together.
// A job's ETA = its remaining work ÷ its own smoothed rate; until it has a rate, its remaining work ÷ the learnt
// throughput shared among the running jobs. Finished jobs teach the throughput (stored in localStorage), so the
// estimate before a Run click (R3c) comes from this machine, not a constant.
//
// Work unit: person-seconds = people (desks + visitors, approximated by the desk count) × simulated seconds × days.

export type JobKind = 'review' | 'replay' | 'gaze' | 'whatif' | 'ab' | 'robust';
export type JobPhase = 'queued' | 'running' | 'done' | 'cancelled' | 'error';

export interface JobSpec {
  /** Stable id: a second add() with the same id replaces the first. */
  id: string;
  kind: JobKind;
  /** Plain-language name: "Simulating 5 days of ARCH540 A". */
  name: string;
  /** Work in person-seconds (people × simulated s × days). */
  work: number;
  /** Progress 0 … 1, polled. */
  progress: () => number;
  /** 'running' | 'done' | 'error' | 'cancelled', polled. */
  phase: () => JobPhase;
  /** Stop the job; absent = cannot be cancelled. */
  cancel?: () => void;
  /** Extra line under the name ("plan A: reused from Design review"). */
  note?: string;
  /** Fidelity level and stage reached, polled (spec §2.8 Jobs panel): "Standard · 3 of 5 days". */
  stage?: () => string;
  /** Days simulated at once (the "5 days in parallel" wording). */
  parallel?: number;
  /** The job's own ETA in seconds when it knows better (NaN = not yet): tier-2 what-if jobs (§11.2 UI contract). */
  etaOf?: () => number;
}

export interface Job extends JobSpec {
  startedAt: number;
  state: JobPhase;
  /** Smoothed person-seconds per wall second (NaN until measured). */
  rate: number;
  lastP: number;
  lastT: number;
  finishedAt?: number;
  /** ETA in seconds (NaN = still estimating). */
  eta: number;
}

const THROUGHPUT_KEY = 'behavior-sim.throughput.v1';
/** Prior when this machine has never finished a job: person-s per wall-s, all parallel lanes together (conservative,
 *  from the ARCH540 B A/B in user testing: 2 × 5 days × 268 people × 12 h took ≈ 25 min ≈ 77 k p·s/s). */
export const PRIOR_THROUGHPUT = 60_000;
const ALPHA = 0.25;

export function loadThroughput(): number {
  try { const v = Number(globalThis.localStorage?.getItem(THROUGHPUT_KEY)); return v > 0 && Number.isFinite(v) ? v : PRIOR_THROUGHPUT; } catch { return PRIOR_THROUGHPUT; }
}
function saveThroughput(v: number) { try { globalThis.localStorage?.setItem(THROUGHPUT_KEY, String(Math.round(v))); } catch { /* private mode */ } }

/** Minutes as a short phrase: "< 1 min", "≈ 4 min", "≈ 1 h 20 min". */
export function minText(min: number): string {
  if (!Number.isFinite(min)) return 'estimating…';
  if (min < 1) return '< 1 min';
  if (min < 60) return `≈ ${Math.round(min)} min`;
  const h = Math.floor(min / 60), m = Math.round(min - 60 * h);
  return `≈ ${h} h${m ? ` ${m} min` : ''}`;
}

/** Person-seconds of a run: people × duration × days. */
export const workOf = (people: number, duration_s: number, days: number) => Math.max(1, people) * Math.max(1, duration_s) * Math.max(1, days);

export class JobManager {
  jobs: Job[] = [];
  /** Learnt throughput, all lanes together [person-s / wall-s]. */
  throughput = loadThroughput();
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private doneListeners = new Set<(j: Job) => void>();
  constructor(private now: () => number = () => Date.now()) {}

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  /** A job reached done / error / cancelled (R3g announcements). */
  onFinish(cb: (j: Job) => void) { this.doneListeners.add(cb); return () => { this.doneListeners.delete(cb); }; }
  private emit() { for (const l of this.listeners) l(); }

  add(spec: JobSpec): Job {
    this.jobs = this.jobs.filter((j) => j.id !== spec.id);
    const t = this.now();
    const job: Job = { ...spec, startedAt: t, state: spec.phase(), rate: NaN, lastP: spec.progress(), lastT: t, eta: NaN };
    this.jobs.push(job);
    this.ensureTimer();
    this.sample();
    return job;
  }

  remove(id: string) { this.jobs = this.jobs.filter((j) => j.id !== id); this.emit(); }
  cancel(id: string) { const j = this.jobs.find((x) => x.id === id); if (!j || !j.cancel) return; j.cancel(); this.finish(j, 'cancelled'); this.emit(); }
  running(): Job[] { return this.jobs.filter((j) => j.state === 'running' || j.state === 'queued'); }

  /** Minutes a job of `work` person-seconds would take if started now, next to what already runs. */
  estimateMin(work: number): number {
    const load = this.running().reduce((s, j) => s + j.work * (1 - j.lastP), 0);
    return (work + load) / Math.max(1, this.throughput) / 60;
  }

  private finish(j: Job, st: JobPhase) {
    if (j.state === 'done' || j.state === 'cancelled' || j.state === 'error') return;
    j.state = st; j.finishedAt = this.now(); j.eta = 0;
    // A finished job teaches the throughput: its work over its wall time, scaled by the share of the machine it had
    // (jobs running alongside slow each other; their count at the end is the approximation).
    if (st === 'done') {
      const wall = (j.finishedAt - j.startedAt) / 1000, others = this.running().length;
      if (wall > 5 && j.work > 1) {
        const solo = (j.work / wall) * (1 + others);
        this.throughput = this.throughput * (1 - ALPHA) + ALPHA * solo;
        saveThroughput(this.throughput);
      }
    }
    for (const l of this.doneListeners) l(j);
  }

  /** One sample: progress since the last one → smoothed rate → ETA. */
  sample() {
    const t = this.now();
    const run = this.jobs.filter((j) => j.state === 'running' || j.state === 'queued');
    for (const j of run) {
      const ph = j.phase();
      if (ph !== 'running' && ph !== 'queued') { this.finish(j, ph); continue; }
      j.state = ph;
      const p = Math.max(0, Math.min(1, j.progress())), dt = (t - j.lastT) / 1000;
      if (dt >= 0.9 && p >= j.lastP) {
        const inst = ((p - j.lastP) * j.work) / dt;
        if (inst > 0) j.rate = Number.isFinite(j.rate) ? j.rate * (1 - ALPHA) + ALPHA * inst : inst;
        j.lastP = p; j.lastT = t;
      }
    }
    const live = this.running();
    const share = Math.max(1, this.throughput) / Math.max(1, live.length);
    for (const j of live) {
      const left = j.work * (1 - Math.max(0, Math.min(1, j.progress())));
      // Before its own rate settles (first 10 s) a job uses its share of the learnt throughput.
      const r = Number.isFinite(j.rate) && t - j.startedAt > 10_000 ? j.rate : share;
      const own = j.etaOf?.();
      j.eta = own !== undefined && Number.isFinite(own) ? Math.max(0, own) : left / Math.max(1, r);
    }
    this.emit();
    if (!live.length && this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  private ensureTimer() { if (!this.timer) this.timer = setInterval(() => this.sample(), 1000); }

  /** "Simulating 5 days in parallel: ≈ 12 min" for the header. */
  headline(): string {
    const live = this.running();
    if (!live.length) return '';
    const eta = Math.max(...live.map((j) => j.eta));
    const days = live.reduce((s, j) => s + (j.parallel ?? 1), 0);
    return `${live.length === 1 ? live[0].name : `${live.length} jobs (${days} days in parallel)`}: ${minText(eta / 60)}`;
  }
}

/** The page's one manager. */
export const jobs = new JobManager();
(globalThis as { __jobs?: JobManager }).__jobs = jobs;
