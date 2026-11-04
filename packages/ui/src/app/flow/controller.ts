// State of the animated flow views of one plan option (P6 animated flow): which layers, which window (peak hour,
// whole day, or "so far" during the time-lapse), the data (run-set flow set, the replay seed's cumulative flows and
// trajectory store) and the animation clock. Views read `overlay()` on every clock tick; React re-renders only on
// `onState` (control changes, data arriving), never per animation frame.
//
// P6 visual review round 2 (R2F3): peak hour and whole day share one absolute unit — the whole day is drawn as the mean
// people per hour over the run window (day ÷ hours) on the peak view's scale top, so the peak lines read visibly
// heavier; switching crossfades over 250 ms. Scrubbing or playing switches to "so far" (cumulative, seed 1) and says so.
import type { Plan, TrajectoryStore } from '@behavior-sim/sim-core';
import { DEFAULT_SHOW, doorTop, EMPTY_MOVEMENT, lineTop, SPOT_MS, TRAIL_S, crossingsUnit, type MovementOverlay, type MovementShow } from '../../layers/movement';
import { AnimClock } from './clock';
import type { ClockFlow, DoorFlow, FlowSet, FlowView, FlowWindow } from './model';
import type { Stat } from '../design/stats';
import { busiest, busiestLink, busyText, flowRanking, linkIn, linkName, scaleSource, topZones, type Busiest, type FlowItem } from './links';
import { fmt } from '../../charts/format';

export type FlowMode = FlowWindow | 'clock';
export const FADE_MS = 250;

const scaleStat = (s: Stat, k: number): Stat => ({ ...s, mean: s.mean * k, sd: s.sd * k, ci: s.ci * k });

/** A view with its cell counts, door crossings and ribbon trips multiplied by k (memoised per view and k): the whole
 *  day per hour (k = 1 / hours), or per 100 people who arrived (A|B, R3-FIX10). */
const scaledCache = new WeakMap<FlowView, Map<string, FlowView>>();
export function scaleView(v: FlowView, k: number, per?: FlowView['per'], ribbonsToo = true): FlowView {
  if (k === 1 && (!per || per === v.per)) return v;
  const key = `${k}:${per ?? ''}:${ribbonsToo}`, m = scaledCache.get(v) ?? scaledCache.set(v, new Map()).get(v)!;
  let o = m.get(key);
  if (o) return o;
  const doors = new Map<string, DoorFlow>();
  // Waits stay people who waited (never per 100 arrived, like the door rate).
  for (const [id, d] of v.doors) doors.set(id, { ...d, ab: scaleStat(d.ab, k), ba: scaleStat(d.ba, k), ...(d.all ? { all: scaleStat(d.all, k) } : {}) });
  const ribbons = ribbonsToo && k !== 1 ? v.ribbons.map((r) => ({ ...r, trips: r.trips * k, stat: scaleStat(r.stat, k), v: r.v.map((x) => x * k) })) : v.ribbons;
  o = { ...v, per: per ?? v.per, levels: v.levels.map((L) => ({ ...L, counts: Float64Array.from(L.counts as ArrayLike<number>, (x) => x * k) })), doors, ribbons, flowMax: v.flowMax * k, ribbonMax: ribbonsToo ? v.ribbonMax * k : v.ribbonMax };
  m.set(key, o);
  return o;
}
/** The whole-day view in mean people per hour over its window (counts and door crossings ÷ hours; ribbons stay
 *  trips/day). Memoised per view. */
export const dayPerHour = (v: FlowView): FlowView => scaleView(v, 3600 / Math.max(1, v.t1 - v.t0), 'hour', false);

export class FlowController {
  readonly clock: AnimClock;
  show: MovementShow = { ...DEFAULT_SHOW };
  mode: FlowMode = 'peak';
  set: FlowSet | null = null;
  clockFlow: ClockFlow | null = null;
  store: TrajectoryStore | null = null;
  plan: Plan | null = null;
  /** Comparison: scale tops shared with the other option (lines, ribbons, door arrows). */
  scaleOverride: { flowMax: number; ribbonMax: number; doorMax?: number } | null = null;
  /** Spotlight of a "show on plan" (R4-FIX1c): a 2 s pulsing halo on a link, door or desk zone, and the focus-chip text. */
  spot: (NonNullable<MovementOverlay['spot']> & { label: string }) | null = null;
  /** Ribbons limited to one desk zone (and destination): a zone row's "show on plan" (R4-FIX1c). */
  ribbonFilter: MovementOverlay['ribbonFilter'] | null = null;
  /** Chevrons on (the 2D view is zoomed past CHEVRON_ZOOM × fit, R4-FIX10a); set by the plan view. */
  chevrons = true;
  private spotRaf = 0;
  /** Light a spot (R4-FIX1c) and repaint for SPOT_MS while it pulses (its own frame loop: dashes may be off). */
  spotlight(s: Omit<NonNullable<FlowController['spot']>, 't0'> | null) {
    this.spot = s ? { ...s, t0: typeof performance !== 'undefined' ? performance.now() : 0 } : null;
    this.emit();
    if (!s || typeof requestAnimationFrame === 'undefined') return;
    cancelAnimationFrame(this.spotRaf);
    const t0 = performance.now();
    const step = () => { for (const l of this.frameListeners) l(); this.spotRaf = performance.now() - t0 < SPOT_MS + 50 ? requestAnimationFrame(step) : 0; };
    this.spotRaf = requestAnimationFrame(step);
  }
  /** The top desk zone by trips per desk (R4-FIX4e), pinned on the plan while the ribbons are on. Trips per desk are
   *  never scaled (R5-FIX6): computed from the unnormalised ribbon view, so A|B and the single plan give one number. */
  zoneMarkLabel(): string {
    const z = this.plan ? topZones(this.plan, this.ribbonViewRaw())[0] : undefined;
    return z ? `top zone: ${fmt(z.per, 1)} trips per desk (${z.desks} desks)` : '';
  }
  private zoneMark(): { zoneMark?: { zone: string; label: string } } {
    const z = this.plan ? topZones(this.plan, this.ribbonViewRaw())[0] : undefined;
    return z ? { zoneMark: { zone: z.zone, label: this.zoneMarkLabel() } } : {};
  }
  /** The one busiest of the layers drawn now (R4-FIX4a; R5-FIX5 item 0 of the one ranked list), memoised per view and
   *  layers so the ring and its route are computed once per window, not per frame. */
  private busyCache: { v: FlowView | null; key: string; route: boolean; b: Busiest | null } | null = null;
  busiest(withRoute = true): Busiest | null {
    const v = this.view(), key = `${this.show.lines}:${this.show.doors}`;
    const c = this.busyCache;
    if (c && c.v === v && c.key === key && (c.route || !withRoute)) return c.b;
    const b = busiest(this.plan, v, this.show, withRoute);
    this.busyCache = { v, key, route: withRoute, b };
    return b;
  }
  /** The one ranked list of the layers drawn now (R5-FIX5): doors by crossings, corridor segments by people. */
  ranking(n = 5): FlowItem[] { return flowRanking(this.plan, this.view(), this.show, n); }
  /** Short unit of the window drawn now: "/h", "/h (day mean)", " so far" (+ the norm label). */
  shortUnit(): string { return (this.mode === 'clock' ? ' so far' : this.mode === 'peak' ? '/h' : '/h (day mean)') + this.normLabel; }
  /** The same in words, for the door callouts: " an hour", " an hour (day mean)", " so far" (+ the norm label). */
  peopleUnit(): string { return (this.mode === 'clock' ? ' so far' : this.mode === 'peak' ? ' an hour' : ' an hour (day mean)') + this.normLabel; }
  /** Run window start (clock of t = 0) and whether a video is being recorded (the clock is then stamped on the canvas). */
  startS = 0; recording = false;
  /** Stamp the line scale large in the corner of the plan (single-plan Flow, R2F6f). */
  stampScale = false;
  /** Multiplier of every count (A|B "per 100 people who arrived", R3-FIX10: 100 ÷ arrived); 1 = totals. */
  norm = 1;
  /** Unit suffix of a normalised view (" per 100 arrived"). */
  normLabel = '';
  /** The 3D view shows this controller: trails are 2D only, so the clock card leaves them out (R3-FIX6e). */
  dim3d = false;
  /** Absolute clip floor [people per unit] (A|B, R3-FIX10): marks under it are not drawn; null = the share rule. */
  floor: number | null = null;
  /** Ghost reference of the other option's scale top (single-plan, R3-FIX10): "A top = 68/h". */
  ghostTop: { label: string; flowMax: number } | null = null;
  /** A 1.5 s chip over the plan (peak ↔ day toggle, R3-FIX5c). */
  flash: { text: string; until: number } | null = null;
  flashChip(text: string, ms = 1500) { this.flash = { text, until: Date.now() + ms }; this.emit(); }
  private stateListeners = new Set<() => void>();
  private frameListeners = new Set<() => void>();
  private cache: { key: number; view: FlowView } | null = null;
  private fadeFrom: FlowView | null = null; private fadeT0 = 0; private fadeRaf = 0;

  constructor(clock = new AnimClock()) { this.clock = clock; }

  onState(cb: () => void) { this.stateListeners.add(cb); return () => { this.stateListeners.delete(cb); }; }
  /** Every animation tick, every crossfade frame and every state change. */
  onTick(cb: () => void) { const a = this.clock.onChange(cb), b = this.onState(cb); this.frameListeners.add(cb); return () => { a(); b(); this.frameListeners.delete(cb); }; }
  emit() { this.cache = null; for (const l of this.stateListeners) l(); }

  update(p: Partial<Pick<FlowController, 'show' | 'mode' | 'set' | 'clockFlow' | 'store' | 'plan' | 'scaleOverride' | 'norm' | 'normLabel' | 'floor' | 'ghostTop' | 'dim3d' | 'ribbonFilter'>>) {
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
      if (this.cache?.key !== key) this.cache = { key, view: this.norm !== 1 ? scaleView(this.clockFlow.at(this.clock.t), this.norm) : this.clockFlow.at(this.clock.t) };
      return this.cache.view;
    }
    const v = this.set?.views[this.mode] ?? null;
    const w = v && this.mode === 'day' ? dayPerHour(v) : v;
    return w && this.norm !== 1 ? scaleView(w, this.norm) : w;
  }

  /** The ribbon view without the per-100 norm (R5-FIX6): every per-desk and per-person rate comes from it. */
  ribbonViewRaw(): FlowView | null {
    if (this.mode === 'clock') return this.clockFlow ? this.clockFlow.at(this.clock.t) : null;
    return this.set?.views.day ?? null;
  }
  /** Ribbons: desk-origin trips per day over the run set (or so far, in the time-lapse). */
  ribbonView(): FlowView | null {
    if (this.mode === 'clock') return this.view();
    const d = this.set?.views.day ?? null;
    return d && this.norm !== 1 ? scaleView(d, this.norm) : d;
  }

  /** Own scale tops, ignoring a comparison override: the clock run's whole day (fixed while it builds up); else the
   *  peak hour's people/h for lines and doors in both windows, the whole day's trips for ribbons. */
  baseScale() {
    const k = this.norm;
    // Line widths scale on the lines only; door arrows on their own top (R4-FIX4b).
    if (this.mode === 'clock' && this.clockFlow) return { flowMax: lineTop(this.clockFlow.full) * k, ribbonMax: this.clockFlow.full.ribbonMax * k, doorMax: doorTop(this.clockFlow.full) * k };
    const pk = this.set?.views.peak, day = this.set?.views.day;
    return { flowMax: lineTop(pk) * k, ribbonMax: (day?.ribbonMax ?? 0) * k, doorMax: doorTop(pk) * k };
  }
  /** The view whose top sets the line scale now: the clock run's whole day, else the peak hour (R3-FIX4a). */
  scaleView(): FlowView | null {
    if (this.mode === 'clock') return this.clockFlow ? (this.norm !== 1 ? scaleView(this.clockFlow.full, this.norm) : this.clockFlow.full) : null;
    const pk = this.set?.views.peak ?? null;
    return pk && this.norm !== 1 ? scaleView(pk, this.norm) : pk;
  }
  /** Scale tops: the comparison's shared ones, else `baseScale()`. */
  scale(_v?: FlowView | null) { return this.scaleOverride ?? this.baseScale(); }

  /** Line / door unit of the current window. */
  unit(): string { return (this.mode === 'clock' ? 'people so far' : this.mode === 'peak' ? 'people/h' : 'people/h (day mean)') + this.normLabel; }

  /** Scale stamp (R3-FIX4a): the thickest mark drawn in this window and, separately, the scale top and what sets it.
   *  Never puts "(day mean)" on a peak-derived number. */
  stampLines(): string[] {
    const v = this.view(), sc = this.scale(v);
    if (!v || !(sc.flowMax > 0)) return [];
    // The one busiest (R5-FIX5): the same item and number as the panel's sentence and bullet, the ring and its callout.
    // Without a plan (no names), the busiest corridor link.
    const l0 = this.plan ? null : busiestLink(v);
    const b = this.busiest(false) ?? (l0 ? { n: l0.n, name: 'the busiest corridor' } : null), top = Math.round(sc.flowMax), src = scaleSource(this.plan, this.scaleView()).text;
    const shared = this.scaleOverride ? ' (shared A|B top)' : '';
    const head = b ? `busiest = ${busyText(b.n)} ${this.mode === 'clock' ? 'people so far' : 'people/h'}${this.normLabel}${this.mode === 'day' ? ' (day mean)' : ''}: ${b.name}` : 'nothing drawn';
    if (this.mode === 'peak') return [head, `line scale top = ${top}${this.normLabel}${shared}${src && !shared ? ` (${src}, peak hour)` : ''}`];
    if (this.mode === 'day') return [head, `line scale fixed to the peak-hour top ${top}${this.normLabel}${shared}`];
    // R4-FIX8c: the unit on the busiest so far.
    return [head, `line scale top ${top}${this.normLabel} (day ${this.clockFlow?.seed ?? 1}, ${clockText(this.startS + (v.t1 ?? 0))} → whole day ${clockText(this.startS + (this.clockFlow?.full.t1 ?? 0))})`];
  }

  /** Trail length [sim s]: at ≥ 60× at least 4 s of wall time (R4-FIX10c, was 1.5 s); slower, the fixed TRAIL_S. */
  trailS(): number { return this.clock.speed >= 60 ? 4 * this.clock.speed : TRAIL_S; }

  /** "So far" (R4-FIX10c): the lines of the last 30 sim-min (cumulative now minus cumulative 30 min ago), same scale. */
  private recentCache: { key: number; view: FlowView } | null = null;
  recentView(): FlowView | null {
    if (this.mode !== 'clock' || !this.clockFlow) return null;
    const t = this.clock.t, key = Math.floor(t / 60);
    if (this.recentCache?.key === key) return this.recentCache.view;
    const now = this.clockFlow.at(t), then = this.clockFlow.at(Math.max(0, t - 1800));
    let v: FlowView = { ...now, levels: now.levels.map((L, li) => ({ ...L, counts: Float64Array.from(L.counts as ArrayLike<number>, (x, i) => Math.max(0, x - Number(then.levels[li].counts[i] ?? 0))) })) };
    if (this.norm !== 1) v = scaleView(v, this.norm);
    this.recentCache = { key, view: v };
    return v;
  }

  /** Peak hour vs day (R2F3d legend): the peak hour's share of the day's door crossings, and the busiest link in the
   *  peak hour [people/h] against the same link's day mean [people/h]. Null without a run set. */
  peakVsDay(): { share: number; peak: number; dayMean: number; dayBest: number; hourShare: number; name: string } | null {
    const pk = this.set?.views.peak, day = this.set?.views.day;
    if (!pk || !day) return null;
    const tot = (v: FlowView) => [...v.doors.values()].reduce((s, d) => s + d.ab.mean + d.ba.mean, 0);
    const k = this.norm, dh = dayPerHour(day);
    // One busiest-link definition (R3-FIX4b): the busiest link of the peak hour, the same link's day mean, and the
    // busiest link of the day window (per hour) for the toggle chip.
    const l = busiestLink(pk);
    return {
      share: tot(day) > 0 ? tot(pk) / tot(day) : NaN, peak: (l?.n ?? 0) * k, dayMean: linkIn(dh, l) * k, dayBest: (busiestLink(dh)?.n ?? 0) * k,
      hourShare: 3600 / Math.max(1, day.t1 - day.t0), name: l && this.plan ? linkName(this.plan, l.level, l.p) : '',
    };
  }

  overlay(on = true): MovementOverlay {
    if (!on) return EMPTY_MOVEMENT;
    const v = this.view(), t = this.clock.t;
    // Presence heat is seed 1 "so far": only in the time-lapse window (R2F3e).
    const heatOn = this.show.heat && this.mode === 'clock';
    const heat = heatOn && this.clockFlow?.presence ? { presence: this.clockFlow.presenceAt(t), presenceMax: this.clockFlow.presenceMax } : {};
    const big = this.bigClock(), sc = this.scale(v);
    const fade = this.fade();
    // The stamp follows the active layers (R4-FIX4c): lines or doors; none for ribbons alone.
    const stamp = this.stampScale && sc.flowMax > 0 && (this.show.lines || this.show.doors)
      ? { scaleStamp: [...this.stampLines(), ...(this.ghostTop ? [`${this.ghostTop.label} top = ${Math.round(this.ghostTop.flowMax)}/h (other run set; widths here use this plan's top)`] : ['widths are comparable only on the A|B tab'])] } : {};
    // The busiest always ringed (R5-FIX5): a door ring, or a halo along a corridor's route with its gutter tag.
    const b = this.show.lines || this.show.doors ? this.busiest(true) : null;
    return { on: true, show: { ...this.show, heat: heatOn }, view: v, ribbonView: this.ribbonView(), scale: sc, t: this.store ? t : NaN, phase: this.clock.dashes ? this.clock.phase : 0, dashes: this.clock.dashes, store: this.store, doorLabels: 6, trailS: this.trailS(), ...heat, ...stamp,
      calloutDoors: this.calloutDoors(), ...(this.floor !== null ? { floor: this.floor } : {}),
      ...(this.fadeFrom && fade < 1 ? { prev: this.fadeFrom, fade } : {}),
      ...(this.norm !== 1 ? { norm: { k: this.norm, label: this.normLabel } } : {}),
      ...(b?.kind === 'door' && b.door ? { namedDoor: b.door } : {}),
      ...(b ? { busiest: { kind: b.kind, level: b.level, p: b.p, pts: b.pts, door: b.door, rooms: b.rooms, name: b.name, n: b.n, tag: b.kind === 'link' ? `corridor · ${busyText(b.n)}${this.shortUnit()}` : `busiest door · ${busyText(b.n)} people${this.peopleUnit()}` } } : {}),
      ...(this.spot ? { spot: this.spot } : {}),
      ...(this.ribbonFilter ? { ribbonFilter: this.ribbonFilter } : {}),
      ...(this.show.ribbons ? this.zoneMark() : {}),
      ...(this.mode === 'clock' ? { recent: this.recentView() } : {}),
      chevrons: this.chevrons,
      ...(this.recording ? { stamp: big ? clockText(this.startS + t) : this.windowBadge(), stampBig: big } : {}) };
  }

  /** The big clock is true only while something on the plan is at the clock: the time-lapse ("so far") or trails. */
  bigClock(): boolean { return this.mode === 'clock' || this.trailsShown(); }
  /** Trails are drawn (2D only, R3-FIX6e). */
  trailsShown(): boolean { return this.show.trails && !!this.store && !this.dim3d; }

  /** The door callout set of the time-lapse, frozen for the whole day (R3-FIX4d): the six busiest doors of the replay
   *  seed's whole day (19:00); undefined in the peak-hour and whole-day maps (busiest of the window). */
  private frozen: { cf: ClockFlow; ids: string[] } | null = null;
  calloutDoors(): string[] | undefined {
    if (this.mode !== 'clock' || !this.clockFlow) return undefined;
    if (this.frozen?.cf !== this.clockFlow) {
      const ids = [...this.clockFlow.full.doors.entries()].sort((a, b) => (b[1].ab.mean + b[1].ba.mean) - (a[1].ab.mean + a[1].ba.mean)).slice(0, 6).map(([id]) => id);
      this.frozen = { cf: this.clockFlow, ids };
    }
    return this.frozen.ids;
  }

  /** Window badge of a time-averaged view: "12:30–13:30 · crossings/h · mean of 5 seeds". */
  windowBadge(): string {
    const v = this.view();
    if (!v) return '';
    const w = `${clockText(this.startS + v.t0)}–${clockText(this.startS + v.t1)}`;
    const seeds = v.n > 1 ? `${v.n}-day average` : `day ${v.seeds[0]}`;
    if (v.window === 'clock') return `${w} · so far, day ${this.clockFlow?.seed ?? ''}`;
    // Built from the active layers (R4-FIX4c): ribbons alone read "trips/day from desk zones", never crossings.
    if (!this.show.lines && !this.show.doors) return this.show.ribbons ? `trips/day from desk zones${this.normLabel} · ${seeds}` : `${w} · ${seeds}`;
    const what = this.show.lines ? `people/h${this.mode === 'day' ? ' (day mean)' : ''}` : crossingsUnit(v);
    // Ribbons always come from the whole day (R3-FIX5a): say so on a peak-hour map.
    const rib = this.show.ribbons && this.mode === 'peak' ? ' · ribbons: whole day' : '';
    return `${w} · ${what}${this.normLabel} · ${v.n > 1 ? `average of ${v.n} simulated days` : `day ${v.seeds[0]}`}${rib}`;
  }

  /** With trails on over a time-averaged map (R2F3g): "lines: 12:30–13:30, 5-seed mean · trails: seed 1 at 12:50". */
  linesNote(): string {
    const v = this.view();
    if (!v || v.window === 'clock' || !this.trailsShown()) return '';
    return `lines: ${clockText(this.startS + v.t0)}–${clockText(this.startS + v.t1)}, ${v.n > 1 ? `${v.n}-day average` : `day ${v.seeds[0]}`} · trails: day ${this.clockFlow?.seed ?? 1} at ${clockText(this.startS + this.clock.t)}`;
  }
}

export const clockText = (s: number) => `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
