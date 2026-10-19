// State of the animated flow views of one plan option (P6 animated flow): which layers, which window (peak hour,
// whole day, or "so far" during the time-lapse), the data (run-set flow set, the replay seed's cumulative flows and
// trajectory store) and the animation clock. Views read `overlay()` on every clock tick; React re-renders only on
// `onState` (control changes, data arriving), never per animation frame.
import type { Plan, TrajectoryStore } from '@behavior-sim/sim-core';
import { DEFAULT_SHOW, EMPTY_MOVEMENT, type MovementOverlay, type MovementShow } from '../../layers/movement';
import { AnimClock } from './clock';
import type { ClockFlow, FlowSet, FlowView, FlowWindow } from './model';

export type FlowMode = FlowWindow | 'clock';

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
  private stateListeners = new Set<() => void>();
  private cache: { key: number; view: FlowView } | null = null;

  constructor(clock = new AnimClock()) { this.clock = clock; }

  onState(cb: () => void) { this.stateListeners.add(cb); return () => { this.stateListeners.delete(cb); }; }
  /** Every animation tick and every state change. */
  onTick(cb: () => void) { const a = this.clock.onChange(cb), b = this.onState(cb); return () => { a(); b(); }; }
  emit() { this.cache = null; for (const l of this.stateListeners) l(); }

  update(p: Partial<Pick<FlowController, 'show' | 'mode' | 'set' | 'clockFlow' | 'store' | 'plan' | 'scaleOverride'>>) { Object.assign(this, p); this.emit(); }
  setShow(p: Partial<MovementShow>) { this.show = { ...this.show, ...p }; this.emit(); }

  /** Start the day time-lapse: flows switch to "so far" so they build up as the clock runs. */
  play(on: boolean) {
    if (on && this.clockFlow) this.mode = 'clock';
    if (on && this.clock.t >= this.clock.duration - 1) this.clock.t = 0;
    this.clock.set({ playing: on });
    this.emit();
  }

  /** The flows drawn now. */
  view(): FlowView | null {
    if (this.mode === 'clock') {
      if (!this.clockFlow) return null;
      const key = Math.floor(this.clock.t);
      if (this.cache?.key !== key) this.cache = { key, view: this.clockFlow.at(this.clock.t) };
      return this.cache.view;
    }
    return this.set?.views[this.mode] ?? null;
  }

  /** Scale tops: the comparison's shared ones, else the clock run's whole day (fixed while it builds up), else the view's. */
  scale(v: FlowView | null) {
    if (this.scaleOverride) return this.scaleOverride;
    if (this.mode === 'clock' && this.clockFlow) return { flowMax: this.clockFlow.full.flowMax, ribbonMax: this.clockFlow.full.ribbonMax };
    return { flowMax: v?.flowMax ?? 0, ribbonMax: v?.ribbonMax ?? 0 };
  }

  overlay(on = true): MovementOverlay {
    if (!on) return EMPTY_MOVEMENT;
    const v = this.view(), t = this.clock.t;
    const heat = this.show.heat && this.clockFlow?.presence ? { presence: this.clockFlow.presenceAt(t), presenceMax: this.clockFlow.presenceMax } : {};
    return { on: true, show: this.show, view: v, scale: this.scale(v), t: this.store ? t : NaN, phase: this.clock.dashes ? this.clock.phase : 0, store: this.store, doorLabels: 6, ...heat, ...(this.recording ? { stamp: clockText(this.startS + t) } : {}) };
  }
}

const clockText = (s: number) => `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
