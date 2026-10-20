// State of the animated flow views of one plan option (P6 animated flow): which layers, which window (peak hour,
// whole day, or "so far" during the time-lapse), the data (run-set flow set, the replay seed's cumulative flows and
// trajectory store) and the animation clock. Views read `overlay()` on every clock tick; React re-renders only on
// `onState` (control changes, data arriving), never per animation frame.
//
// P6 visual review round 2 (R2F3): peak hour and whole day share one absolute unit — the whole day is drawn as the mean
// people per hour over the run window (day ÷ hours) on the peak view's scale top, so the peak lines read visibly
// heavier; switching crossfades over 250 ms. Scrubbing or playing switches to "so far" (cumulative, seed 1) and says so.
import type { Plan, TrajectoryStore } from '@behavior-sim/sim-core';
import { DEFAULT_SHOW, EMPTY_MOVEMENT, TRAIL_S, crossingsUnit, type MovementOverlay, type MovementShow } from '../../layers/movement';
import { AnimClock } from './clock';
import type { ClockFlow, DoorFlow, FlowSet, FlowView, FlowWindow } from './model';
import type { Stat } from '../design/stats';

export type FlowMode = FlowWindow | 'clock';
export const FADE_MS = 250;

const scaleStat = (s: Stat, k: number): Stat => ({ ...s, mean: s.mean * k, sd: s.sd * k, ci: s.ci * k });

/** The whole-day view in mean people per hour over its window (counts and door crossings ÷ hours; ribbons stay
 *  trips/day). Memoised per view. */
const perHourCache = new WeakMap<FlowView, FlowView>();
export function dayPerHour(v: FlowView): FlowView {
  let o = perHourCache.get(v);
  if (o) return o;
  const k = 3600 / Math.max(1, v.t1 - v.t0);
  const doors = new Map<string, DoorFlow>();
  for (const [id, d] of v.doors) doors.set(id, { ab: scaleStat(d.ab, k), ba: scaleStat(d.ba, k) });
  o = { ...v, per: 'hour', levels: v.levels.map((L) => ({ ...L, counts: Float64Array.from(L.counts as ArrayLike<number>, (x) => x * k) })), doors, flowMax: v.flowMax * k };
  perHourCache.set(v, o);
  return o;
}

export class FlowController {
  readonly clock: AnimClock;
  show: MovementShow = { ...DEFAULT_SHOW };
  mode: FlowMode = 'peak';
  set: FlowSet | null = null;
  clockFlow: ClockFlow | null = null;
  store: TrajectoryStore | null = null;
  plan: Plan | null = null;
  /** Comparison: scale tops shared with the other option. */
  scaleOverride: { flowMax: number; ribbonMax: number } | null = null;
  /** Run window start (clock of t = 0) and whether a video is being recorded (the clock is then stamped on the canvas). */
  startS = 0; recording = false;
  /** Stamp the line scale large in the corner of the plan (single-plan Flow, R2F6f). */
  stampScale = false;
  private stateListeners = new Set<() => void>();
  private frameListeners = new Set<() => void>();
  private cache: { key: number; view: FlowView } | null = null;
  private fadeFrom: FlowView | null = null; private fadeT0 = 0; private fadeRaf = 0;

  constructor(clock = new AnimClock()) { this.clock = clock; }

  onState(cb: () => void) { this.stateListeners.add(cb); return () => { this.stateListeners.delete(cb); }; }
  /** Every animation tick, every crossfade frame and every state change. */
  onTick(cb: () => void) { const a = this.clock.onChange(cb), b = this.onState(cb); this.frameListeners.add(cb); return () => { a(); b(); this.frameListeners.delete(cb); }; }
  emit() { this.cache = null; for (const l of this.stateListeners) l(); }

  update(p: Partial<Pick<FlowController, 'show' | 'mode' | 'set' | 'clockFlow' | 'store' | 'plan' | 'scaleOverride'>>) {
    if (p.mode && p.mode !== this.mode) this.startFade();
    Object.assign(this, p); this.emit();
  }
  setShow(p: Partial<MovementShow>) { this.show = { ...this.show, ...p }; this.emit(); }

  /** Crossfade from the view drawn now (R2F3d), FADE_MS long, its own frame loop (dashes may be off). */
  private startFade() {
    this.fadeFrom = this.view();
    if (!this.fadeFrom || typeof requestAnimationFrame === 'undefined') { this.fadeFrom = null; return; }
    this.fadeT0 = performance.now();
    cancelAnimationFrame(this.fadeRaf);
    const step = () => {
      for (const l of this.frameListeners) l();
      this.fadeRaf = this.fade() < 1 ? requestAnimationFrame(step) : 0;
      if (!this.fadeRaf) this.fadeFrom = null;
    };
    this.fadeRaf = requestAnimationFrame(step);
  }
  private fade() { return this.fadeFrom ? Math.min(1, (performance.now() - this.fadeT0) / FADE_MS) : 1; }

  /** Start / stop the day time-lapse: flows switch to "so far" so they build up as the clock runs. Never plays without
   *  a trajectory store. Returns true when this switched the window to "so far" (the UI says so). */
  play(on: boolean): boolean {
    if (on && !this.store) return false;
    let switched = false;
    if (on && this.clockFlow && this.mode !== 'clock') { this.startFade(); this.mode = 'clock'; switched = true; }
    if (on && this.clock.t >= this.clock.duration - 1) this.clock.t = 0;
    this.clock.set({ playing: on });
    this.emit();
    return switched;
  }

  /** Move the clock (scrubber). In the peak-hour or whole-day map this switches to "so far" (the clock only means
   *  something there); returns true when it switched. */
  scrub(t: number): boolean {
    let switched = false;
    if (this.mode !== 'clock' && this.clockFlow) { this.startFade(); this.mode = 'clock'; switched = true; }
    this.clock.set({ t });
    if (switched) this.emit();
    return switched;
  }

  /** The flows drawn now. Whole day: mean people per hour over the window (same unit as the peak hour). */
  view(): FlowView | null {
    if (this.mode === 'clock') {
      if (!this.clockFlow) return null;
      const key = Math.floor(this.clock.t);
      if (this.cache?.key !== key) this.cache = { key, view: this.clockFlow.at(this.clock.t) };
      return this.cache.view;
    }
    const v = this.set?.views[this.mode] ?? null;
    return v && this.mode === 'day' ? dayPerHour(v) : v;
  }

  /** Ribbons: desk-origin trips per day over the run set (or so far, in the time-lapse). */
  ribbonView(): FlowView | null {
    return this.mode === 'clock' ? this.view() : this.set?.views.day ?? null;
  }

  /** Own scale tops, ignoring a comparison override: the clock run's whole day (fixed while it builds up); else the
   *  peak hour's people/h for lines and doors in both windows, the whole day's trips for ribbons. */
  baseScale() {
    if (this.mode === 'clock' && this.clockFlow) return { flowMax: this.clockFlow.full.flowMax, ribbonMax: this.clockFlow.full.ribbonMax };
    const pk = this.set?.views.peak, day = this.set?.views.day;
    return { flowMax: pk?.flowMax ?? 0, ribbonMax: day?.ribbonMax ?? 0 };
  }
  /** Scale tops: the comparison's shared ones, else `baseScale()`. */
  scale(_v?: FlowView | null) { return this.scaleOverride ?? this.baseScale(); }

  /** Line / door unit of the current window. */
  unit(): string { return this.mode === 'clock' ? 'people so far' : this.mode === 'peak' ? 'people/h' : 'people/h (day mean)'; }

  /** Trail length [sim s]: ≈ 1.5 s of wall time at ≥ 60× (P6 review round 1, V8); slower, the fixed TRAIL_S. */
  trailS(): number { return this.clock.speed >= 60 ? 1.5 * this.clock.speed : TRAIL_S; }

  /** Peak hour vs day (R2F3d legend): the peak hour's share of the day's door crossings, and the busiest link in the
   *  peak hour [people/h] against the same link's day mean [people/h]. Null without a run set. */
  peakVsDay(): { share: number; peak: number; dayMean: number } | null {
    const pk = this.set?.views.peak, day = this.set?.views.day;
    if (!pk || !day) return null;
    const tot = (v: FlowView) => [...v.doors.values()].reduce((s, d) => s + d.ab.mean + d.ba.mean, 0);
    const dh = dayPerHour(day);
    let best = 0, li = -1, bi = -1;
    pk.levels.forEach((L, l) => { for (let i = 0; i < L.counts.length; i++) if (L.counts[i] > best) { best = L.counts[i]; li = l; bi = i; } });
    return { share: tot(day) > 0 ? tot(pk) / tot(day) : NaN, peak: best, dayMean: li >= 0 ? dh.levels[li].counts[bi] : NaN };
  }

  overlay(on = true): MovementOverlay {
    if (!on) return EMPTY_MOVEMENT;
    const v = this.view(), t = this.clock.t;
    // Presence heat is seed 1 "so far": only in the time-lapse window (R2F3e).
    const heatOn = this.show.heat && this.mode === 'clock';
    const heat = heatOn && this.clockFlow?.presence ? { presence: this.clockFlow.presenceAt(t), presenceMax: this.clockFlow.presenceMax } : {};
    const big = this.bigClock(), sc = this.scale(v);
    const fade = this.fade();
    const stamp = this.stampScale && sc.flowMax > 0 && (this.show.lines || this.show.doors)
      ? { scaleStamp: [`thickest = ${Math.round(sc.flowMax)} ${this.unit()}`, 'widths are comparable only on the A|B tab'] } : {};
    return { on: true, show: { ...this.show, heat: heatOn }, view: v, ribbonView: this.ribbonView(), scale: sc, t: this.store ? t : NaN, phase: this.clock.dashes ? this.clock.phase : 0, dashes: this.clock.dashes, store: this.store, doorLabels: 6, trailS: this.trailS(), ...heat, ...stamp,
      ...(this.fadeFrom && fade < 1 ? { prev: this.fadeFrom, fade } : {}),
      ...(this.recording ? { stamp: big ? clockText(this.startS + t) : this.windowBadge(), stampBig: big } : {}) };
  }

  /** The big clock is true only while something on the plan is at the clock: the time-lapse ("so far") or trails. */
  bigClock(): boolean { return this.mode === 'clock' || (this.show.trails && !!this.store); }

  /** Window badge of a time-averaged view: "12:30–13:30 · crossings/h · mean of 5 seeds". */
  windowBadge(): string {
    const v = this.view();
    if (!v) return '';
    const w = `${clockText(this.startS + v.t0)}–${clockText(this.startS + v.t1)}`;
    if (v.window === 'clock') return `${w} · so far, seed ${this.clockFlow?.seed ?? ''}`;
    return `${w} · ${crossingsUnit(v)} · ${v.n > 1 ? `mean of ${v.n} seeds` : `seed ${v.seeds[0]}`}`;
  }

  /** With trails on over a time-averaged map (R2F3g): "lines: 12:30–13:30, 5-seed mean · trails: seed 1 at 12:50". */
  linesNote(): string {
    const v = this.view();
    if (!v || v.window === 'clock' || !(this.show.trails && this.store)) return '';
    return `lines: ${clockText(this.startS + v.t0)}–${clockText(this.startS + v.t1)}, ${v.n > 1 ? `${v.n}-seed mean` : `seed ${v.seeds[0]}`} · trails: seed ${this.clockFlow?.seed ?? 1} at ${clockText(this.startS + this.clock.t)}`;
  }
}

export const clockText = (s: number) => `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
